import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { prisma } from "../db.js";
import { ApiError } from "../errors.js";
import { assertStaffAccess } from "../staffAccess.js";
import { recordAdminAudit } from "../audit.js";
import { inspectUpload } from "../uploadGuard.js";
import {
  decryptBytes,
  encryptBytes,
  encryptPII,
} from "../fieldCrypto.js";
import { parseRegistrationDetails } from "../registrationDetails.js";
import {
  createKycSignedDownload,
  KYC_VAULT_PREFIX,
  putKycVaultObject,
} from "../media/r2.js";
import { redis } from "../redis.js";
import { Prisma, Role } from "@prisma/client";
import QRCode from "qrcode";
import { submitKycReviewCase } from "../kycReview.js";

const SCAN_TTL_MS = 10 * 60 * 1000;
const MAX_FILE_BYTES = 8 * 1024 * 1024;
const SCAN_RL_LIMIT = 10; // requests per minute per IP on page open + uploads
const SCAN_STATUS_RL_LIMIT = 60; // lightweight status polls every 2-3s for 10 min
const SCAN_RL_WINDOW_SECONDS = 60;
const SCAN_IMAGE_MIMES = new Set(["image/jpeg", "image/png", "image/webp"]);
const scanRoot = fileURLToPath(
  new URL("../../private-uploads/kyc-scan/", import.meta.url),
);

const KYC_STAFF = [
  Role.SUPER_ADMIN,
  Role.ADMIN,
  Role.KYC_OFFICER,
  Role.KYC_VERIFIER,
  Role.KYC_ONBOARDING_OFFICER,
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
    applicantRole: z.enum([
      "consumer",
      "ride_driver",
      "cargo_driver",
      "moped_courier",
      "fleet_partner",
      "restaurant",
      "grocery_store",
      "pharmacy",
      "shop",
      "beauty",
    ]).optional(),
    note: z.string().trim().max(300).optional(),
  })
  .strict();

const SCAN_CHECKLISTS = {
  consumer: [
    { code: "GOVERNMENT_ID_FRONT", label: "ID front" },
    { code: "GOVERNMENT_ID_BACK", label: "ID back" },
    { code: "SELFIE", label: "Live selfie" },
  ],
  ride_driver: [
    { code: "GOVERNMENT_ID_FRONT", label: "ID front" },
    { code: "GOVERNMENT_ID_BACK", label: "ID back" },
    { code: "DRIVER_LICENSE", label: "Driver's license" },
    { code: "VEHICLE_REGISTRATION", label: "Vehicle registration" },
    { code: "SELFIE", label: "Live selfie" },
  ],
  cargo_driver: [
    { code: "GOVERNMENT_ID_FRONT", label: "ID front" },
    { code: "GOVERNMENT_ID_BACK", label: "ID back" },
    { code: "DRIVER_LICENSE", label: "Driver's license" },
    { code: "VEHICLE_REGISTRATION", label: "Vehicle registration" },
    { code: "SELFIE", label: "Live selfie" },
  ],
  moped_courier: [
    { code: "GOVERNMENT_ID_FRONT", label: "ID front" },
    { code: "GOVERNMENT_ID_BACK", label: "ID back" },
    { code: "DRIVER_LICENSE", label: "Courier license" },
    { code: "VEHICLE_REGISTRATION", label: "Moped registration" },
    { code: "SELFIE", label: "Live selfie" },
  ],
  fleet_partner: [
    { code: "OWNER_ID", label: "Owner ID" },
    { code: "BUSINESS_LICENSE", label: "Business registration" },
    { code: "TAX_REGISTRATION", label: "Tax registration" },
    { code: "FLEET_VEHICLES", label: "Fleet vehicle records" },
    { code: "SELFIE", label: "Live selfie" },
  ],
  restaurant: [
    { code: "OWNER_ID", label: "Owner ID" },
    { code: "BUSINESS_LICENSE", label: "Business registration" },
    { code: "TAX_REGISTRATION", label: "Tax registration" },
    { code: "STOREFRONT_PHOTO", label: "Storefront photo" },
  ],
  grocery_store: [
    { code: "OWNER_ID", label: "Owner ID" },
    { code: "BUSINESS_LICENSE", label: "Business registration" },
    { code: "TAX_REGISTRATION", label: "Tax registration" },
    { code: "STOREFRONT_PHOTO", label: "Storefront photo" },
  ],
  pharmacy: [
    { code: "OWNER_ID", label: "Owner ID" },
    { code: "BUSINESS_LICENSE", label: "Business registration" },
    { code: "TAX_REGISTRATION", label: "Tax registration" },
    { code: "STOREFRONT_PHOTO", label: "Storefront photo" },
  ],
  shop: [
    { code: "OWNER_ID", label: "Owner ID" },
    { code: "BUSINESS_LICENSE", label: "Business registration" },
    { code: "TAX_REGISTRATION", label: "Tax registration" },
    { code: "STOREFRONT_PHOTO", label: "Storefront photo" },
  ],
  beauty: [
    { code: "OWNER_ID", label: "Owner ID" },
    { code: "BUSINESS_LICENSE", label: "Business registration" },
    { code: "TAX_REGISTRATION", label: "Tax registration" },
    { code: "STOREFRONT_PHOTO", label: "Storefront photo" },
  ],
} as const;

const ocrFieldsSchema = z.object({
  firstName: z.string().max(100).nullable().optional(),
  lastName: z.string().max(100).nullable().optional(),
  birthDate: z.string().max(20).nullable().optional(),
  driverLicenseNumber: z.string().max(80).nullable().optional(),
  licenseExpiresAt: z.string().max(20).nullable().optional(),
  vehicleMakeModel: z.string().max(120).nullable().optional(),
  vehicleColor: z.string().max(60).nullable().optional(),
  plateNumber: z.string().max(40).nullable().optional(),
  businessName: z.string().max(160).nullable().optional(),
  ownerFirstName: z.string().max(100).nullable().optional(),
  ownerLastName: z.string().max(100).nullable().optional(),
  tinHvhh: z.string().max(40).nullable().optional(),
  businessAddress: z.string().max(300).nullable().optional(),
}).strict();

const submitKycSchema = z.object({
  extractedFields: ocrFieldsSchema.optional(),
}).strict();
const scanQrSchema = z.object({ url: z.string().url().max(2048) }).strict();

const pushTokenSchema = z
  .object({ token: z.string().trim().min(10).max(200) })
  .strict();

function scanClientIp(request: FastifyRequest): string {
  const fwd = request.headers["cf-connecting-ip"] ?? request.headers["x-forwarded-for"];
  const raw = Array.isArray(fwd) ? fwd[0] : fwd;
  return (raw ?? request.ip ?? "").split(",")[0]?.trim() || request.ip || "unknown";
}

function deviceFingerprint(request: FastifyRequest): string {
  const ua = request.headers["user-agent"] ?? "";
  return createHash("sha256")
    .update(`${scanClientIp(request)}|${ua}`)
    .digest("hex");
}

function deviceInfo(request: FastifyRequest): Record<string, unknown> {
  const ua = String(request.headers["user-agent"] ?? "");
  const kind = /ipad|tablet/i.test(ua)
    ? "tablet"
    : /iphone/i.test(ua)
      ? "phone"
      : /mobile|android/i.test(ua)
        ? "phone"
        : "desktop";
  const browser = /edg\//i.test(ua)
    ? "Edge"
    : /crios|chrome/i.test(ua)
      ? "Chrome"
      : /fxios|firefox/i.test(ua)
        ? "Firefox"
        : /safari/i.test(ua)
          ? "Safari"
          : "Browser";
  const os = /iphone/i.test(ua)
    ? "iPhone"
    : /ipad/i.test(ua)
      ? "iPad"
      : /android/i.test(ua)
        ? "Android"
        : "Device";
  const ip = scanClientIp(request);
  const masked = ip.includes(".")
    ? ip.split(".").map((p, i) => (i < 3 ? p : "x")).join(".")
    : ip.slice(0, 6) + "…";
  return {
    kind,
    label: `${os} · ${browser}`,
    ipMasked: masked,
    userAgent: ua.slice(0, 200),
  };
}

function generatePairingCode(): string {
  const n = String(Math.floor(100000 + Math.random() * 900000));
  return `${n.slice(0, 3)}-${n.slice(3)}`;
}

/** Per-IP throttle on the public scan surface; status polls get a higher budget. */
async function assertScanRateLimit(
  request: FastifyRequest,
  limit: number,
): Promise<void> {
  const key = `kycscan:rl:${limit}:${scanClientIp(request)}`;
  const count = await redis.incr(key);
  if (count === 1) await redis.expire(key, SCAN_RL_WINDOW_SECONDS);
  if (count > limit) {
    throw new ApiError(429, "RATE_LIMITED", "Too many requests. Try again in a minute.");
  }
}

function scanPageHtml(token: string): string {
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Vonix KYC Scan</title>
<style>
body{font-family:-apple-system,sans-serif;max-width:520px;margin:24px auto;padding:0 16px;color:#111;background:#fff}
button{display:block;width:100%;padding:14px;font-size:16px;border:0;border-radius:12px;background:#0066ff;color:#fff;margin:12px 0}
img{max-width:100%;border-radius:8px;margin:8px 0}
#status{color:#555;font-size:14px}
#code{font-size:44px;font-weight:800;letter-spacing:6px;text-align:center;margin:18px 0;font-family:ui-monospace,monospace}
.card{border:1px solid #e3e8ef;border-radius:16px;padding:16px;margin:12px 0}
.hidden{display:none}
</style></head>
<body>
<div id="pending" class="card hidden">
  <h3 style="margin:0 0 6px">Pairing code</h3>
  <div id="code"></div>
  <p id="status" style="text-align:center">Waiting for VONIX OPS operator approval…</p>
</div>
<div id="capture" class="hidden">
  <h2>Vonix KYC document capture</h2>
  <p id="status2">Photograph each document, then tap Finish.</p>
  <div id="checklist"></div>
  <input id="cam" type="file" accept="image/jpeg,image/png,image/webp" capture="environment" hidden />
  <button id="pick">Capture next document</button>
  <div id="preview"></div>
  <button id="finish">Finish</button>
</div>
<div id="done" class="card hidden"><h3>Done</h3><p id="status3"></p></div>
<script>
const token=${JSON.stringify(token)};
const files=[];
let requiredDocuments=[];
let uploadKey=null;
const pending=document.getElementById('pending');
const capture=document.getElementById('capture');
const done=document.getElementById('done');
const status=document.getElementById('status');
const status2=document.getElementById('status2');
const status3=document.getElementById('status3');
const codeEl=document.getElementById('code');
const checklistEl=document.getElementById('checklist');

function show(el){pending.classList.add('hidden');capture.classList.add('hidden');done.classList.add('hidden');el.classList.remove('hidden');}
function terminal(msg){show(done);status3.textContent=msg;}

document.getElementById('pick').onclick=()=>document.getElementById('cam').click();
document.getElementById('cam').onchange=e=>{
  const f=e.target.files[0];
  if(f){
    const requirement=requiredDocuments[files.length];
    if(!requirement){status2.textContent='All required documents have been captured.';e.target.value='';return;}
    files.push({file:f,kind:requirement.code,label:requirement.label});
    const row=document.createElement('div');row.className='card';
    const title=document.createElement('strong');title.textContent=requirement.label;
    const img=document.createElement('img');img.src=URL.createObjectURL(f);img.alt=requirement.label;
    row.append(title,img);document.getElementById('preview').appendChild(row);
    renderChecklist();
  }
  e.target.value='';
};

function renderChecklist(){
  checklistEl.replaceChildren();
  requiredDocuments.forEach((item,index)=>{
    const row=document.createElement('p');
    row.textContent=(index<files.length?'✓ ':'○ ')+item.label;
    checklistEl.appendChild(row);
  });
  const next=requiredDocuments[files.length];
  document.getElementById('pick').disabled=!next;
  document.getElementById('pick').textContent=next?'Capture '+next.label:'All documents captured';
  document.getElementById('finish').disabled=files.length<requiredDocuments.length;
  status2.textContent=next?'Next: '+next.label:'All required documents are ready to upload.';
}

async function poll(){
  try{
    const r=await fetch('/kyc-scan/'+token+'/status');
    if(r.status===429){status.textContent='Too many requests — retrying…';return;}
    const s=await r.json();
    if(s.status==='PENDING_APPROVAL'){
      show(pending);
      codeEl.textContent=s.pairingCode||'——————';
      status.textContent='Waiting for VONIX OPS operator approval… ('+Math.max(0,Math.ceil((s.secondsLeft||0)/60))+' min left)';
      return;
    }
    if(s.status==='APPROVED'){
      uploadKey=s.uploadKey;
      requiredDocuments=Array.isArray(s.requiredDocuments)?s.requiredDocuments:[];
      renderChecklist();
      show(capture);
      return;
    }
    if(s.status==='COMPLETED'||s.status==='KYC_SUBMITTED'){terminal('Documents sent securely. You can close this page.');return;}
    if(s.status==='REJECTED'){terminal('This scan session was rejected by the operator.');return;}
    terminal('This scan session has expired. Ask the operator for a new QR code.');
  }catch(e){status.textContent='Connection problem — retrying…';}
}
poll();setInterval(poll,2500);

document.getElementById('finish').onclick=async()=>{
  if(!files.length||files.length<requiredDocuments.length){status2.textContent='Capture every required document before finishing.';return;}
  status2.textContent='Uploading…';
  for(let i=0;i<files.length;i++){
    const fd=new FormData();fd.append(files[i].kind,files[i].file,files[i].file.name||('doc'+i+'.jpg'));
    const up=await fetch('/kyc-scan/'+token+'/files',{method:'POST',headers:{'x-scan-key':uploadKey||''},body:fd});
    if(!up.ok){status2.textContent='Upload failed ('+up.status+'). The session may have expired — ask for a new QR code.';return;}
  }
  const fin=await fetch('/kyc-scan/'+token+'/finish',{method:'POST',headers:{'x-scan-key':uploadKey||''}});
  if(fin.ok){terminal('Done — documents sent to the KYC team. You can close this page.');}
  else{status2.textContent='Saved, but finish failed ('+fin.status+').';}
};
</script></body></html>`;
}

type ScanSession = NonNullable<
  Awaited<ReturnType<typeof prisma.kycScanSession.findUnique>>
>;

type ScanFileMetadata = {
  objectKey: string;
  kind?: string;
  name?: string;
  mime?: string;
  size?: number;
};

function isScanFileMetadata(value: unknown): value is ScanFileMetadata {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }
  const file = value as Record<string, unknown>;
  return (
    typeof file.objectKey === "string" &&
    (file.kind === undefined || typeof file.kind === "string") &&
    (file.name === undefined || typeof file.name === "string") &&
    (file.mime === undefined || typeof file.mime === "string") &&
    (file.size === undefined ||
      (typeof file.size === "number" && Number.isFinite(file.size)))
  );
}

async function getSessionByToken(token: string): Promise<ScanSession> {
  const session = await prisma.kycScanSession.findUnique({ where: { token } });
  if (!session) {
    throw new ApiError(404, "SCAN_SESSION_NOT_FOUND", "Scan session not found.");
  }
  return session;
}

async function expireIfNeeded(session: ScanSession): Promise<ScanSession> {
  // Legacy sessions created before the pairing handshake used "OPEN".
  if (session.status === "OPEN") {
    return prisma.kycScanSession.update({
      where: { id: session.id },
      data: {
        status: "PENDING_APPROVAL",
        pairingCode: session.pairingCode ?? generatePairingCode(),
      },
    });
  }
  const expired =
    session.expiresAt.getTime() < Date.now() ||
    session.status === "EXPIRED";
  if (expired && session.status !== "EXPIRED" && session.status !== "COMPLETED") {
    return prisma.kycScanSession.update({
      where: { id: session.id },
      data: { status: "EXPIRED" },
    });
  }
  return session;
}

/** Guards shared by phone upload/finish: APPROVED + device + one-time key. */
function assertUploadAllowed(
  request: FastifyRequest,
  session: ScanSession,
): void {
  if (session.status !== "APPROVED") {
    throw new ApiError(
      403,
      "SCAN_NOT_APPROVED",
      "This scan session is not approved yet. Enter the pairing code shown on this page in VONIX OPS.",
    );
  }
  if (!session.uploadKey) {
    throw new ApiError(403, "SCAN_NOT_APPROVED", "This scan session is not approved yet.");
  }
  const provided = request.headers["x-scan-key"];
  const key = Array.isArray(provided) ? provided[0] : provided;
  if (key !== session.uploadKey) {
    throw new ApiError(403, "SCAN_KEY_INVALID", "Invalid scan session key.");
  }
  if (session.deviceFingerprint && deviceFingerprint(request) !== session.deviceFingerprint) {
    throw new ApiError(403, "SCAN_DEVICE_MISMATCH", "This session is bound to a different device.");
  }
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
    const requiredDocuments = input.applicantRole
      ? SCAN_CHECKLISTS[input.applicantRole]
      : [];
    if (input.targetUserId) {
      const target = await prisma.user.findUnique({
        where: { id: input.targetUserId },
        select: { id: true },
      });
      if (!target) {
        throw new ApiError(404, "KYC_TARGET_NOT_FOUND", "The onboarding account was not found.");
      }
    }
    const session = await prisma.kycScanSession.create({
      data: {
        // 256-bit non-guessable token — never a sequential/internal ID.
        token: randomBytes(32).toString("base64url"),
        staffUserId: request.user.sub,
        targetUserId: input.targetUserId ?? null,
        applicantRole: input.applicantRole ?? null,
        source: "OFFICE_WALK_IN",
        requiredDocuments: requiredDocuments as Prisma.InputJsonValue,
        note: input.note ?? null,
        status: "PENDING_APPROVAL",
        pairingCode: generatePairingCode(),
        expiresAt: new Date(Date.now() + SCAN_TTL_MS),
      },
      select: { token: true, pairingCode: true, expiresAt: true },
    });
    return {
      token: session.token,
      pairingCode: session.pairingCode,
      scanPath: `/kyc-scan/${session.token}`,
      expiresAt: session.expiresAt,
    };
  });

  app.post("/kyc/scan-sessions/:token/qr", async (request) => {
    requireKycStaff(request);
    const { token } = z.object({ token: z.string().min(8).max(128) }).parse(request.params);
    const { url } = scanQrSchema.parse(request.body ?? {});
    const scanUrl = new URL(url);
    const forwardedHost = request.headers["x-forwarded-host"];
    const hostHeader = Array.isArray(forwardedHost)
      ? forwardedHost[0]
      : forwardedHost ?? request.headers.host;
    const forwardedProto = request.headers["x-forwarded-proto"];
    const protocol = Array.isArray(forwardedProto)
      ? forwardedProto[0]?.split(",")[0]?.trim()
      : forwardedProto?.split(",")[0]?.trim();
    const originHeader = request.headers.origin;
    const requestOrigin =
      typeof originHeader === "string"
        ? z.string().url().safeParse(originHeader)
        : hostHeader
          ? z.string().url().safeParse(`${protocol ?? "https"}://${hostHeader}`)
          : null;
    if (
      !requestOrigin?.success ||
      scanUrl.origin !== new URL(requestOrigin.data).origin ||
      scanUrl.pathname !== `/kyc-scan/${token}` ||
      scanUrl.search ||
      scanUrl.hash
    ) {
      throw new ApiError(400, "INVALID_SCAN_URL", "The QR code URL must point to this scan session on this site.");
    }
    const svg = await QRCode.toString(scanUrl.toString(), {
      type: "svg",
      width: 240,
      margin: 2,
      color: { dark: "#0F172A", light: "#FFFFFF" },
    });
    return { svg };
  });

  app.get("/kyc/scan-sessions/:token", async (request) => {
    requireKycStaff(request);
    const { token } = z.object({ token: z.string().min(8).max(128) }).parse(request.params);
    const session = await getSessionByToken(token);
    return {
      status: session.status,
      pairingCode: session.pairingCode,
      expiresAt: session.expiresAt,
      files: session.files ?? [],
      applicantRole: session.applicantRole,
      source: session.source,
      requiredDocuments: session.requiredDocuments ?? [],
      deviceInfo: session.deviceInfo ?? null,
      phoneOpenedAt: session.phoneOpenedAt,
      approvedAt: session.approvedAt,
      completedAt: session.completedAt,
      createdAt: session.createdAt,
    };
  });

  app.post("/kyc/scan-sessions/:token/approve", async (request) => {
    requireKycStaff(request);
    const { token } = z.object({ token: z.string().min(8).max(128) }).parse(request.params);
    const session = await expireIfNeeded(await getSessionByToken(token));
    if (session.status !== "PENDING_APPROVAL") {
      throw new ApiError(
        409,
        "SCAN_NOT_PENDING",
        `This session is ${session.status.toLowerCase()} — it cannot be approved.`,
      );
    }
    if (!session.deviceFingerprint) {
      throw new ApiError(
        409,
        "PHONE_NOT_CHECKED_IN",
        "The phone has not opened the scan page yet. Ask the operator to scan the QR code first.",
      );
    }
    const updated = await prisma.kycScanSession.update({
      where: { id: session.id },
      data: {
        status: "APPROVED",
        uploadKey: randomBytes(32).toString("base64url"),
        approvedAt: new Date(),
        approvedByStaffId: request.user.sub,
      },
      select: { status: true, approvedAt: true },
    });
    await recordAdminAudit(request, {
      action: "kyc_scan.approve",
      entityType: "KycScanSession",
      entityId: session.id,
      metadata: { token, pairingCode: session.pairingCode, deviceInfo: session.deviceInfo },
    });
    return { ok: true, ...updated };
  });

  app.post("/kyc/scan-sessions/:token/reject", async (request) => {
    requireKycStaff(request);
    const { token } = z.object({ token: z.string().min(8).max(128) }).parse(request.params);
    const session = await expireIfNeeded(await getSessionByToken(token));
    if (session.status === "COMPLETED" || session.status === "EXPIRED") {
      throw new ApiError(409, "SCAN_TERMINAL", "This session is already closed.");
    }
    await prisma.kycScanSession.update({
      where: { id: session.id },
      data: { status: "REJECTED", completedAt: new Date() },
    });
    await recordAdminAudit(request, {
      action: "kyc_scan.reject",
      entityType: "KycScanSession",
      entityId: session.id,
      metadata: { token, pairingCode: session.pairingCode },
    });
    return { ok: true, status: "REJECTED" };
  });

  app.post("/kyc/scan-sessions/:token/finish", async (request) => {
    requireKycStaff(request);
    const { token } = z.object({ token: z.string().min(8).max(128) }).parse(request.params);
    const session = await expireIfNeeded(await getSessionByToken(token));
    if (session.status === "COMPLETED" || session.status === "EXPIRED") {
      throw new ApiError(409, "SCAN_TERMINAL", "This session is already closed.");
    }
    await prisma.kycScanSession.update({
      where: { id: session.id },
      data: { status: "EXPIRED", completedAt: new Date() },
    });
    await recordAdminAudit(request, {
      action: "kyc_scan.finish",
      entityType: "KycScanSession",
      entityId: session.id,
      metadata: { token, pairingCode: session.pairingCode },
    });
    return { ok: true, status: "EXPIRED" };
  });

  app.get("/kyc/scan-sessions/:token/files/:index/url", async (request) => {
    requireKycStaff(request);
    const params = z
      .object({ token: z.string().min(8).max(128), index: z.coerce.number().int().min(0) })
      .parse(request.params);
    const session = await getSessionByToken(params.token);
    const files = Array.isArray(session.files) ? (session.files as { objectKey?: string }[]) : [];
    const objectKey = files[params.index]?.objectKey;
    if (!objectKey) {
      throw new ApiError(404, "FILE_NOT_FOUND", "No uploaded file at this index.");
    }
    const url = await createKycSignedDownload(objectKey);
    if (!url) {
      throw new ApiError(503, "STORAGE_UNAVAILABLE", "Document storage is not configured.");
    }
    return { url };
  });

  /**
   * OCR / vision auto-fill: reads the first uploaded document image and asks a
   * vision-capable chat model for structured KYC fields. The response is always
   * editable — staff review before applying to a profile.
   */
  app.post("/kyc/scan-sessions/:token/extract", async (request) => {
    requireKycStaff(request);
    const { token } = z.object({ token: z.string().min(8).max(128) }).parse(request.params);
    const session = await expireIfNeeded(await getSessionByToken(token));
    const files = Array.isArray(session.files)
      ? (session.files as { objectKey?: string; mime?: string }[])
      : [];
    const target = files.find((f) => f.objectKey) ?? null;
    if (!target?.objectKey) {
      throw new ApiError(400, "NO_FILES", "No scanned documents to extract from yet.");
    }

    const apiKey =
      process.env.KYC_OCR_API_KEY ?? process.env.CAMPAIGN_AI_API_KEY ?? null;
    const baseUrl = (
      process.env.KYC_OCR_BASE_URL ??
      process.env.CAMPAIGN_AI_BASE_URL ??
      ""
    ).replace(/\/$/, "");
    if (!apiKey || !baseUrl) {
      throw new ApiError(
        503,
        "OCR_NOT_CONFIGURED",
        "Document OCR is not configured on this deployment.",
      );
    }

    // Resolve plaintext image bytes: R2 vault (signed URL → ciphertext →
    // decrypt) or the local encrypted fallback on disk.
    let imageBytes: Buffer | null = null;
    let mime = target.mime ?? "image/jpeg";
    if (target.objectKey.startsWith("kyc-scan-local/")) {
      const localPath = resolve(
        scanRoot,
        target.objectKey.slice("kyc-scan-local/".length),
      );
      try {
        const raw = await readFile(localPath);
        imageBytes = decryptBytes(raw) ?? null;
      } catch {
        imageBytes = null;
      }
    } else {
      const signed = await createKycSignedDownload(target.objectKey);
      if (signed) {
        const res = await fetch(signed);
        if (res.ok) {
          const raw = Buffer.from(await res.arrayBuffer());
          imageBytes = decryptBytes(raw) ?? raw;
          const ct = res.headers.get("content-type") ?? "";
          if (ct.startsWith("image/")) mime = ct;
        }
      }
    }
    if (!imageBytes || imageBytes.length === 0) {
      throw new ApiError(422, "OCR_NO_IMAGE", "Could not read the scanned document image.");
    }

    const model =
      process.env.KYC_OCR_MODEL ??
      process.env.CAMPAIGN_AI_MODEL ??
      "gpt-4o-mini";
    const prompt = [
      "Extract identity fields from this Armenian KYC document image (ID card, driver license, vehicle registration, or business tax certificate).",
      "Return ONLY a JSON object with these keys (use null when unreadable):",
      "firstName, lastName, birthDate (YYYY-MM-DD), driverLicenseNumber, vehicleMakeModel, vehicleColor, plateNumber, businessName, ownerFirstName, ownerLastName, tinHvhh (Armenian tax ID), businessAddress.",
      "Do not guess — null is better than wrong.",
    ].join(" ");
    const visionRes = await fetch(`${baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        temperature: 0,
        response_format: { type: "json_object" },
        messages: [
          {
            role: "user",
            content: [
              { type: "text", text: prompt },
              {
                type: "image_url",
                image_url: {
                  url: `data:${mime};base64,${imageBytes.toString("base64")}`,
                },
              },
            ],
          },
        ],
      }),
    });
    if (!visionRes.ok) {
      throw new ApiError(
        502,
        "OCR_UPSTREAM",
        `OCR provider returned ${visionRes.status}.`,
      );
    }
    const payload = (await visionRes.json()) as {
      choices?: { message?: { content?: string } }[];
    };
    const rawContent = payload.choices?.[0]?.message?.content ?? "{}";
    let fields: Record<string, unknown> = {};
    try {
      fields = JSON.parse(rawContent) as Record<string, unknown>;
    } catch {
      const match = /\{[\s\S]*\}/.exec(rawContent);
      if (match) {
        try {
          fields = JSON.parse(match[0]) as Record<string, unknown>;
        } catch {
          fields = {};
        }
      }
    }
    await recordAdminAudit(request, {
      action: "kyc_scan.extract",
      entityType: "KycScanSession",
      entityId: session.id,
      metadata: { token, keys: Object.keys(fields) },
    });
    return {
      fields,
      editable: true,
      note: "Review and correct fields before applying — OCR output is a suggestion only.",
    };
  });

  app.post("/kyc/scan-sessions/:token/submit", async (request) => {
    requireKycStaff(request);
    const { token } = z.object({ token: z.string().min(8).max(128) }).parse(request.params);
    const input = submitKycSchema.parse(request.body ?? {});
    const session = await expireIfNeeded(await getSessionByToken(token));
    if (session.status !== "APPROVED" && session.status !== "COMPLETED") {
      throw new ApiError(
        409,
        "SCAN_NOT_READY",
        "Approve the phone and upload documents before submitting this KYC application.",
      );
    }
    if (!session.targetUserId) {
      throw new ApiError(
        409,
        "KYC_TARGET_REQUIRED",
        "This scan session is not linked to a partner account.",
      );
    }
    const rawFiles = Array.isArray(session.files) ? session.files : [];
    const files = rawFiles.filter(isScanFileMetadata);
    if (files.length === 0 || files.length !== rawFiles.length) {
      throw new ApiError(400, "NO_FILES", "Upload at least one valid document first.");
    }

    const target = await prisma.user.findUnique({
      where: { id: session.targetUserId },
      select: {
        id: true,
        accountId: true,
        roles: true,
        opsRegistrationDetailsEncrypted: true,
        driverProfile: { select: { id: true } },
        merchantProfile: { select: { id: true, category: true } },
        fleetPartnerId: true,
      },
    });
    const isConsumer = target?.roles.includes(Role.CLIENT) ?? false;
    if (
      !target ||
      (!target.driverProfile &&
        !target.merchantProfile &&
        !target.fleetPartnerId &&
        !isConsumer)
    ) {
      throw new ApiError(
        404,
        "PARTNER_ACCOUNT_NOT_FOUND",
        "The linked partner account no longer exists.",
      );
    }

    let registrationDetails: Record<string, unknown> = {};
    if (target.opsRegistrationDetailsEncrypted) {
      // Never throw on a null/legacy/differently-shaped payload: OPS-created
      // (OFFICE_WALK_IN) partners may not carry the app-registered shape. An
      // unreadable blob degrades to `{}` so KYC submit is never blocked.
      registrationDetails = parseRegistrationDetails(
        target.opsRegistrationDetailsEncrypted,
      ).details;
    }

    const extractedFields = Object.fromEntries(
      Object.entries(input.extractedFields ?? {}).filter(
        ([, value]) => typeof value === "string" && value.trim().length > 0,
      ),
    );
    const permanentFiles = await Promise.all(
      files.map(async (file) => {
        let objectKey = file.objectKey;
        if (objectKey.startsWith("kyc-scan-local/")) {
          const suffix = objectKey.slice("kyc-scan-local/".length);
          const sessionPrefix = `${session.id}/`;
          const fileName = suffix.startsWith(sessionPrefix)
            ? suffix.slice(sessionPrefix.length)
            : "";
          if (!fileName || fileName.includes("/") || fileName.includes("..")) {
            throw new ApiError(422, "INVALID_SCAN_FILE", "A scanned file reference is invalid.");
          }
          const encrypted = await readFile(join(scanRoot, session.id, fileName));
          const durableKey = `${KYC_VAULT_PREFIX}/${target.id}/ops/${session.id}/${randomUUID()}.enc`;
          const stored = await putKycVaultObject({
            key: durableKey,
            body: encrypted,
            contentType: "application/octet-stream",
          });
          if (!stored) {
            throw new ApiError(
              503,
              "KYC_STORAGE_UNAVAILABLE",
              "Private document storage is required to submit KYC.",
            );
          }
          objectKey = stored;
        }
        if (!objectKey.startsWith(`${KYC_VAULT_PREFIX}/`)) {
          throw new ApiError(
            422,
            "INVALID_SCAN_FILE",
            "Scanned documents must be stored in the private KYC vault.",
          );
        }
        return {
          userId: target.id,
          r2Key: objectKey,
          kind: file.kind ?? "OPS_ONBOARDING_SCAN",
          originalName: file.name ?? null,
          contentType: file.mime ?? null,
          sizeBytes: file.size ?? null,
          status: "PENDING_REVIEW",
        };
      }),
    );

    const submittedAt = new Date();
    await prisma.$transaction(async (tx) => {
      const claimed = await tx.kycScanSession.updateMany({
        where: {
          id: session.id,
          targetUserId: target.id,
          status: { in: ["APPROVED", "COMPLETED"] },
        },
        data: {
          status: "KYC_SUBMITTED",
          completedAt: submittedAt,
          uploadKey: null,
        },
      });
      if (claimed.count !== 1) {
        throw new ApiError(
          409,
          "SCAN_ALREADY_SUBMITTED",
          "This scan session has already been submitted or closed.",
        );
      }
      await tx.partnerDocument.createMany({ data: permanentFiles });
      await tx.user.update({
        where: { id: target.id },
        data: {
          verificationStatus: "PENDING_REVIEW",
          verificationReason: null,
          opsRegistrationDetailsEncrypted: encryptPII(
            JSON.stringify({
              ...registrationDetails,
              ocrExtractedFields: extractedFields,
            }),
          ),
        },
      });
      if (target.driverProfile) {
        await tx.driverProfile.update({
          where: { id: target.driverProfile.id },
          data: {
            isVerified: false,
            isOnline: false,
            verificationStatus: "PENDING_REVIEW",
          },
        });
      }
      if (target.merchantProfile) {
        await tx.merchantProfile.update({
          where: { id: target.merchantProfile.id },
          data: {
            isVerified: false,
            acceptsOrders: false,
            verificationStatus: "PENDING_REVIEW",
          },
        });
      }
      if (target.fleetPartnerId) {
        await tx.fleetPartner.update({
          where: { id: target.fleetPartnerId },
          data: {
            isVerified: false,
            isActive: false,
            verificationStatus: "PENDING_REVIEW",
          },
        });
      }
      const applicantRole =
        session.applicantRole ??
        (target.driverProfile
          ? target.roles.includes(Role.MOPED_COURIER)
            ? "moped_courier"
            : target.roles.includes(Role.CARGO_DRIVER)
              ? "cargo_driver"
              : "ride_driver"
          : target.merchantProfile
            ? target.merchantProfile.category.toLowerCase()
            : target.fleetPartnerId
              ? "fleet_partner"
              : "consumer");
      await submitKycReviewCase(tx, {
        userId: target.id,
        source: session.source,
        applicantRole,
        scanSessionId: session.id,
      });
    });
    await recordAdminAudit(request, {
      action: "partner_kyc.submit",
      entityType: "User",
      entityId: target.id,
      metadata: {
        documentCount: permanentFiles.length,
        extractedFieldNames: Object.keys(extractedFields),
        roles: target.roles,
      },
    });
    return {
      accountId: target.accountId,
      verificationStatus: "PENDING_REVIEW",
      documentCount: permanentFiles.length,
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
        pairingCode: true,
        note: true,
        expiresAt: true,
        completedAt: true,
        createdAt: true,
        deviceInfo: true,
        phoneOpenedAt: true,
        files: true,
        targetUser: { select: { accountId: true, firstName: true, lastName: true } },
      },
    });
    return { sessions };
  });
}

/** Terminal sessions are burned — every subsequent public hit gets 410. */
const SCAN_TERMINAL_STATUSES = new Set(["COMPLETED", "KYC_SUBMITTED", "EXPIRED", "REJECTED", "BURNED"]);

function assertScanSessionLive(session: ScanSession): void {
  if (SCAN_TERMINAL_STATUSES.has(session.status)) {
    throw new ApiError(410, "SCAN_SESSION_BURNED", "This scan session has been closed.");
  }
}

/** Public phone-capture page + upload (no auth — token + pairing + device lock). */
export async function kycScanPublicRoutes(app: FastifyInstance): Promise<void> {
  app.addHook("onRequest", async (request) => {
    // Phones poll /status every 2-3s for up to 10 min — give that endpoint a
    // 60/min budget while page opens and uploads stay at a strict 10/min.
    const isStatusPoll = /\/kyc-scan\/[^/?]+\/status(?:\?|$)/.test(request.url);
    await assertScanRateLimit(
      request,
      isStatusPoll ? SCAN_STATUS_RL_LIMIT : SCAN_RL_LIMIT,
    );
  });

  app.addHook("onSend", async (request, reply) => {
    reply.header("x-content-type-options", "nosniff");
    reply.header(
      "content-security-policy",
      "default-src 'none'; img-src 'self' data: blob:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'",
    );
    reply.header("referrer-policy", "no-referrer");
  });

  // iOS Safari auto-requests these on page load — answer cleanly instead of
  // letting them fall through to the 404 mismatch logger.
  for (const iconPath of [
    "/favicon.ico",
    "/apple-touch-icon.png",
    "/apple-touch-icon-precomposed.png",
  ]) {
    app.get(iconPath, async (_request, reply) => reply.code(204).send());
  }

  app.get("/kyc-scan/:token", async (request, reply) => {
    const { token } = z.object({ token: z.string().min(8).max(128) }).parse(request.params);
    const session = await expireIfNeeded(await getSessionByToken(token));
    if (SCAN_TERMINAL_STATUSES.has(session.status)) {
      reply.code(410);
      reply.header("content-type", "text/html; charset=utf-8");
      return "<!doctype html><html><body style='font-family:sans-serif;text-align:center;padding:40px'><h2>Link expired</h2><p>This scan session has been closed. Ask the operator for a new QR code.</p></body></html>";
    }
    // Instant check-in: stamp phoneOpenedAt + device fingerprint the moment
    // the HTML page is requested — before the first /status poll lands.
    if (!session.phoneOpenedAt || !session.deviceInfo) {
      await prisma.kycScanSession.update({
        where: { id: session.id },
        data: {
          phoneOpenedAt: session.phoneOpenedAt ?? new Date(),
          deviceInfo: (session.deviceInfo ?? deviceInfo(request)) as never,
          deviceFingerprint:
            session.deviceFingerprint ?? deviceFingerprint(request),
        },
      });
    }
    reply.header("content-type", "text/html; charset=utf-8");
    return scanPageHtml(token);
  });

  app.get("/kyc-scan/:token/status", async (request) => {
    const { token } = z.object({ token: z.string().min(8).max(128) }).parse(request.params);
    let session = await expireIfNeeded(await getSessionByToken(token));
    assertScanSessionLive(session);
    const secondsLeft = Math.max(
      0,
      Math.floor((session.expiresAt.getTime() - Date.now()) / 1000),
    );

    // First phone check-in registers the device fingerprint while pending.
    if (
      session.status === "PENDING_APPROVAL" &&
      (!session.deviceFingerprint || !session.phoneOpenedAt)
    ) {
      session = await prisma.kycScanSession.update({
        where: { id: session.id },
        data: {
          deviceFingerprint: session.deviceFingerprint ?? deviceFingerprint(request),
          deviceInfo: (session.deviceInfo ?? deviceInfo(request)) as never,
          phoneOpenedAt: session.phoneOpenedAt ?? new Date(),
        },
      });
    }

    const base = {
      status: session.status,
      requiredDocuments: session.requiredDocuments ?? [],
      applicantRole: session.applicantRole,
      pairingCode: session.pairingCode,
      expiresAt: session.expiresAt,
      secondsLeft,
    };
    if (session.status === "APPROVED") {
      const fingerprintOk =
        !session.deviceFingerprint ||
        deviceFingerprint(request) === session.deviceFingerprint;
      return fingerprintOk && session.uploadKey
        ? { ...base, uploadKey: session.uploadKey }
        : { ...base, uploadKey: null };
    }
    return { ...base, uploadKey: null };
  });

  app.post("/kyc-scan/:token/files", async (request) => {
    const { token } = z.object({ token: z.string().min(8).max(128) }).parse(request.params);
    const session = await expireIfNeeded(await getSessionByToken(token));
    assertScanSessionLive(session);
    assertUploadAllowed(request, session);

    const parts = request.files();
    const existing = Array.isArray(session.files) ? (session.files as unknown[]) : [];
    const added: Record<string, unknown>[] = [];
    const requiredDocuments = Array.isArray(session.requiredDocuments)
      ? session.requiredDocuments as { code?: unknown }[]
      : [];
    const existingKinds = new Set(
      existing.flatMap((file) =>
        isScanFileMetadata(file) && file.kind ? [file.kind] : [],
      ),
    );

    for await (const part of parts) {
      const raw = await part.toBuffer();
      if (raw.length === 0 || raw.length > MAX_FILE_BYTES) {
        throw new ApiError(413, "FILE_TOO_LARGE", "Each file must be under 8 MB.");
      }
      const declared = part.mimetype.toLowerCase();
      if (!SCAN_IMAGE_MIMES.has(declared)) {
        throw new ApiError(
          415,
          "UNSUPPORTED_FILE",
          "Only JPG, PNG and WebP images are accepted.",
        );
      }
      // Magic-byte verification + EXIF/metadata strip via sharp re-encode.
      const clean = await inspectUpload(raw, declared);
      if (!SCAN_IMAGE_MIMES.has(clean.mime)) {
        throw new ApiError(415, "UNSUPPORTED_FILE", "Only JPG, PNG and WebP images are accepted.");
      }
      const ext = clean.mime === "image/png" ? "png" : clean.mime === "image/webp" ? "webp" : "jpg";
      const requestedKind =
        typeof part.fieldname === "string" &&
        requiredDocuments.some((document) => document.code === part.fieldname)
          ? part.fieldname
          : requiredDocuments.find(
              (document) =>
                typeof document.code === "string" &&
                !existingKinds.has(document.code) &&
                !added.some((file) => file.kind === document.code),
            )?.code;
      if (requiredDocuments.length && typeof requestedKind !== "string") {
        throw new ApiError(
          422,
          "UNEXPECTED_KYC_DOCUMENT",
          "The uploaded document does not match the required checklist.",
        );
      }
      if (
        typeof requestedKind === "string" &&
        existingKinds.has(requestedKind)
      ) {
        throw new ApiError(
          409,
          "DUPLICATE_KYC_DOCUMENT",
          "That checklist item already has an uploaded document.",
        );
      }
      const vaultKey = `${"kyc-vault"}/scan/${session.id}/${randomUUID()}.${ext}.enc`;
      const encrypted = encryptBytes(clean.buffer);
      const objectKey = await putKycVaultObject({
        key: vaultKey,
        body: encrypted,
        contentType: "application/octet-stream",
      });
      if (!objectKey) {
        throw new ApiError(
          503,
          "KYC_STORAGE_UNAVAILABLE",
          "Private document storage is required to upload KYC scans.",
        );
      }
      added.push({
        kind:
          typeof requestedKind === "string"
            ? requestedKind
            : "OPS_ONBOARDING_SCAN",
        name: part.filename || `document-${added.length + 1}.${ext}`,
        mime: clean.mime,
        size: clean.size,
        objectKey,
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
    // Persist uploaded KYC scans immediately to PartnerDocument so the OPS
    // review queue sees them without waiting for scan-session finish.
      if (session.targetUserId && added.length > 0) {
        const targetUserId = session.targetUserId;
        await prisma.partnerDocument.createMany({
          data: added.map((file) => ({
            userId: targetUserId,
            kind:
              typeof file.kind === "string" ? file.kind : "OPS_ONBOARDING_SCAN",
            r2Key: file.objectKey as string,
            originalName: (file.name as string) ?? undefined,
            contentType: (file.mime as string) ?? undefined,
            sizeBytes: typeof file.size === "number" ? file.size : null,
            status: "PENDING_REVIEW",
          })),
        });
      }
    return { received: added.length, total: existing.length + added.length };
  });

  app.post("/kyc-scan/:token/finish", async (request) => {
    const { token } = z.object({ token: z.string().min(8).max(128) }).parse(request.params);
    const session = await expireIfNeeded(await getSessionByToken(token));
    assertScanSessionLive(session);
    assertUploadAllowed(request, session);
    const files = Array.isArray(session.files) ? session.files : [];
    if (files.length === 0) {
      throw new ApiError(400, "NO_FILES", "Upload at least one document before finishing.");
    }
    const requiredDocuments = Array.isArray(session.requiredDocuments)
      ? session.requiredDocuments as { code?: unknown }[]
      : [];
    if (
      requiredDocuments.some(
        (required) =>
          typeof required.code !== "string" ||
          !files.some(
            (file) =>
              isScanFileMetadata(file) && file.kind === required.code,
          ),
      )
    ) {
      throw new ApiError(
        422,
        "KYC_CHECKLIST_INCOMPLETE",
        "Capture every required document before submitting this application.",
      );
    }
    await prisma.kycScanSession.update({
      where: { id: session.id },
      data: {
        status: "COMPLETED",
        completedAt: new Date(),
        uploadKey: null,
      },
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
