import { mkdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { prisma } from "../db.js";
import { ApiError } from "../errors.js";
import { assertStaffAccess } from "../staffAccess.js";
import { Role } from "@prisma/client";

const SCAN_TTL_MS = 30 * 60 * 1000;
const MAX_FILE_BYTES = 10 * 1024 * 1024;
const scanRoot = fileURLToPath(
  new URL("../../private-uploads/kyc-scan/", import.meta.url),
);

const KYC_STAFF = [
  Role.SUPER_ADMIN,
  Role.ADMIN,
  Role.KYC_OFFICER,
  Role.KYC_VERIFIER,
  Role.IN_OFFICE_VERIFIER,
  Role.OPERATIONS_MANAGER,
] as const;

function requireKycStaff(request: FastifyRequest): void {
  if (!request.user?.roles.some((r) => (KYC_STAFF as readonly string[]).includes(r))) {
    throw new ApiError(403, "FORBIDDEN", "KYC staff access is required.");
  }
}

const createSessionSchema = z
  .object({
    targetUserId: z.string().trim().min(1).max(128).optional(),
    note: z.string().trim().max(300).optional(),
  })
  .strict();

const pushTokenSchema = z
  .object({ token: z.string().trim().min(10).max(200) })
  .strict();

function scanPageHtml(token: string): string {
  return `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Vonix KYC Scan</title>
<style>body{font-family:-apple-system,sans-serif;max-width:520px;margin:24px auto;padding:0 16px;color:#111}
button{display:block;width:100%;padding:14px;font-size:16px;border:0;border-radius:12px;background:#0066ff;color:#fff;margin:12px 0}
img{max-width:100%;border-radius:8px;margin:8px 0}video{width:100%;border-radius:12px}#status{color:#555;font-size:14px}</style></head>
<body><h2>Vonix KYC document capture</h2>
<p id="status">Photograph each document, then tap Finish.</p>
<input id="cam" type="file" accept="image/*" capture="environment" multiple hidden />
<button id="pick">Add photos</button>
<div id="preview"></div>
<button id="finish">Finish</button>
<script>
const token=${JSON.stringify(token)};
const files=[];
const status=document.getElementById('status');
document.getElementById('pick').onclick=()=>document.getElementById('cam').click();
document.getElementById('cam').onchange=e=>{
  for(const f of e.target.files){files.push(f);
    const img=document.createElement('img');img.src=URL.createObjectURL(f);
    document.getElementById('preview').appendChild(img);}
  e.target.value='';status.textContent=files.length+' file(s) ready';};
document.getElementById('finish').onclick=async()=>{
  if(!files.length){status.textContent='Add at least one photo first.';return;}
  status.textContent='Uploading…';
  const fd=new FormData();
  files.forEach((f,i)=>fd.append('file'+i,f,f.name||('doc'+i+'.jpg')));
  const up=await fetch('/kyc-scan/'+token+'/files',{method:'POST',body:fd});
  if(!up.ok){status.textContent='Upload failed ('+up.status+'). Try again.';return;}
  const fin=await fetch('/kyc-scan/'+token+'/finish',{method:'POST'});
  status.textContent=fin.ok?'Done — documents sent to the KYC team. You can close this page.':'Saved, but finish failed ('+fin.status+').';};
</script></body></html>`;
}

async function getOpenSession(token: string) {
  const session = await prisma.kycScanSession.findUnique({ where: { token } });
  if (!session) throw new ApiError(404, "SCAN_SESSION_NOT_FOUND", "Scan session not found.");
  if (session.status !== "OPEN" || session.expiresAt.getTime() < Date.now()) {
    throw new ApiError(410, "SCAN_SESSION_EXPIRED", "This scan session expired or was completed.");
  }
  return session;
}

/** Staff-side scan session management (mounted under /v1/admin). */
export async function kycScanAdminRoutes(app: FastifyInstance): Promise<void> {
  app.addHook("preHandler", async (request) => {
    await app.authenticate(request);
    await assertStaffAccess(request);
  });

  app.post("/kyc/scan-sessions", async (request) => {
    requireKycStaff(request);
    const input = createSessionSchema.parse(request.body ?? {});
    const session = await prisma.kycScanSession.create({
      data: {
        staffUserId: request.user.sub,
        targetUserId: input.targetUserId ?? null,
        note: input.note ?? null,
        expiresAt: new Date(Date.now() + SCAN_TTL_MS),
      },
      select: { token: true, expiresAt: true },
    });
    return { token: session.token, scanPath: `/kyc-scan/${session.token}`, expiresAt: session.expiresAt };
  });

  app.get("/kyc/scan-sessions/:token", async (request) => {
    requireKycStaff(request);
    const { token } = z.object({ token: z.string().min(8).max(128) }).parse(request.params);
    const session = await prisma.kycScanSession.findUnique({ where: { token } });
    if (!session) throw new ApiError(404, "SCAN_SESSION_NOT_FOUND", "Scan session not found.");
    return {
      status: session.status,
      expiresAt: session.expiresAt,
      files: session.files ?? [],
      completedAt: session.completedAt,
    };
  });

  app.get("/kyc/scan-sessions", async (request) => {
    requireKycStaff(request);
    const sessions = await prisma.kycScanSession.findMany({
      orderBy: { createdAt: "desc" },
      take: 25,
      select: {
        token: true,
        status: true,
        note: true,
        expiresAt: true,
        completedAt: true,
        createdAt: true,
        targetUser: { select: { accountId: true, firstName: true, lastName: true } },
      },
    });
    return { sessions };
  });
}

/** Public phone-capture page + upload (no auth — token is the capability). */
export async function kycScanPublicRoutes(app: FastifyInstance): Promise<void> {
  app.get("/kyc-scan/:token", async (request, reply) => {
    const { token } = z.object({ token: z.string().min(8).max(128) }).parse(request.params);
    await getOpenSession(token);
    reply.type("text/html");
    return scanPageHtml(token);
  });

  app.post("/kyc-scan/:token/files", async (request) => {
    const { token } = z.object({ token: z.string().min(8).max(128) }).parse(request.params);
    const session = await getOpenSession(token);
    const parts = request.files();
    const dir = resolve(scanRoot, session.id);
    await mkdir(dir, { recursive: true, mode: 0o700 });
    const existing = Array.isArray(session.files) ? (session.files as unknown[]) : [];
    const added: Record<string, unknown>[] = [];
    for await (const part of parts) {
      const buffer = await part.toBuffer();
      if (buffer.length === 0 || buffer.length > MAX_FILE_BYTES) {
        throw new ApiError(413, "FILE_TOO_LARGE", "Each file must be under 10 MB.");
      }
      const mime = part.mimetype.toLowerCase();
      const ok =
        mime === "application/pdf" ||
        mime === "image/jpeg" ||
        mime === "image/png" ||
        mime === "image/jpg" ||
        mime === "image/webp" ||
        mime === "image/heic";
      if (!ok) {
        throw new ApiError(400, "UNSUPPORTED_FILE", "Only PDF, JPG, JPEG, PNG images are accepted.");
      }
      const ext = mime === "application/pdf" ? "pdf" : mime.includes("png") ? "png" : "jpg";
      const name = `${randomUUID()}.${ext}`;
      await writeFile(join(dir, name), buffer, { mode: 0o600 });
      added.push({
        name: part.filename || name,
        mime,
        size: buffer.length,
        objectKey: `kyc-scan/${session.id}/${name}`,
        uploadedAt: new Date().toISOString(),
      });
    }
    if (added.length === 0) {
      throw new ApiError(400, "NO_FILES", "No files were uploaded.");
    }
    await prisma.kycScanSession.update({
      where: { id: session.id },
      data: { files: [...existing, ...added] as never },
    });
    return { received: added.length, total: existing.length + added.length };
  });

  app.post("/kyc-scan/:token/finish", async (request) => {
    const { token } = z.object({ token: z.string().min(8).max(128) }).parse(request.params);
    const session = await getOpenSession(token);
    const files = Array.isArray(session.files) ? session.files : [];
    if (files.length === 0) {
      throw new ApiError(400, "NO_FILES", "Upload at least one document before finishing.");
    }
    await prisma.kycScanSession.update({
      where: { id: session.id },
      data: { status: "COMPLETED", completedAt: new Date() },
    });
    return { ok: true };
  });
}

/** Device push-token registration (mounted under /v1/devices). */
export async function deviceRoutes(app: FastifyInstance): Promise<void> {
  app.addHook("preHandler", async (request) => {
    await app.authenticate(request);
  });
  app.post("/push-token", async (request) => {
    const input = pushTokenSchema.parse(request.body ?? {});
    await prisma.user.update({
      where: { id: request.user.sub },
      data: { expoPushToken: input.token },
    });
    return { ok: true };
  });
}

/** Public office directory for the "Visit Office" screen (mounted under /v1/public). */
export async function publicDirectoryRoutes(app: FastifyInstance): Promise<void> {
  app.get("/offices", async () => {
    const offices = await prisma.office.findMany({
      where: { isActive: true },
      orderBy: { name: "asc" },
      select: {
        id: true,
        name: true,
        nameHy: true,
        nameRu: true,
        nameFr: true,
        city: true,
        district: true,
        address: true,
        workingHours: true,
        latitude: true,
        longitude: true,
        phone: true,
      },
    });
    return { offices };
  });
}
