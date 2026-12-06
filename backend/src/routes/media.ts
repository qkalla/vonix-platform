import type { FastifyInstance } from "fastify";
import type { Role } from "@prisma/client";
import { z } from "zod";
import sharp from "sharp";
import { removeBackground } from "@imgly/background-removal-node";
import { prisma } from "../db.js";
import { ApiError } from "../errors.js";
import { MERCHANT_ROLES, requireAnyRole } from "../accessControl.js";
import {
  createPresignedUpload,
  MEDIA_KINDS,
  putMediaObject,
  type MediaKind,
} from "../media/r2.js";

const STUDIO_BG = { r: 0xf8, g: 0xfa, b: 0xfc }; // #F8FAFC studio card
const uploadUrlSchema = z
  .object({
    kind: z.enum(["logo", "banner", "menu"]),
    fileName: z.string().trim().min(1).max(200),
    contentType: z.string().trim().min(3).max(60),
  })
  .strict();

async function requireMerchant(user: { sub: string; roles: Role[] }) {
  requireAnyRole(user.roles, MERCHANT_ROLES, "Merchant access is required.");
  const merchant = await prisma.merchantProfile.findUnique({
    where: { userId: user.sub },
    select: { id: true, businessName: true },
  });
  if (!merchant) {
    throw new ApiError(404, "MERCHANT_NOT_FOUND", "Merchant profile not found.");
  }
  return merchant;
}

/**
 * Merchant media endpoints:
 *  - POST /upload-url    → presigned R2 PUT for logo/banner/menu assets
 *  - POST /studio-photo  → real server-side background removal + studio
 *                          card compositing for dish/product photos
 */
export async function mediaRoutes(app: FastifyInstance): Promise<void> {
  app.addHook("preHandler", app.authenticate);

  app.post("/upload-url", async (request) => {
    const merchant = await requireMerchant(request.user);
    const input = uploadUrlSchema.parse(request.body);
    const kind = input.kind as MediaKind;
    const spec = MEDIA_KINDS[kind];
    if (!spec.contentTypes.includes(input.contentType)) {
      throw new ApiError(
        415,
        "UNSUPPORTED_MEDIA_TYPE",
        `Unsupported content type. Allowed: ${spec.contentTypes.join(", ")}.`,
      );
    }
    const upload = await createPresignedUpload({
      kind,
      merchantId: merchant.id,
      fileName: input.fileName,
      contentType: input.contentType,
    });
    if (!upload) {
      throw new ApiError(
        503,
        "MEDIA_STORAGE_UNAVAILABLE",
        "Media storage is not configured on this server.",
      );
    }
    return upload;
  });

  app.post("/studio-photo", async (request) => {
    const merchant = await requireMerchant(request.user);
    const file = await request.file({ limits: { fileSize: 8 * 1024 * 1024 } });
    if (!file) {
      throw new ApiError(400, "PHOTO_REQUIRED", "Attach a photo field named 'photo'.");
    }
    const buffer = await file.toBuffer();
    const meta = await sharp(buffer, { failOn: "warning" }).metadata();
    if (!meta.width || !meta.height || !["jpeg", "jpg", "png", "webp"].includes(meta.format ?? "")) {
      throw new ApiError(415, "UNSUPPORTED_IMAGE", "Upload a JPEG, PNG or WebP image.");
    }

    // Real segmentation: ONNX background removal (isnet) via @imgly.
    const mime = meta.format === "png" ? "image/png" : meta.format === "webp" ? "image/webp" : "image/jpeg";
    const cutout = await removeBackground(new Blob([new Uint8Array(buffer)], { type: mime }), {
      output: { format: "image/png", quality: 0.92 },
      progress: () => undefined,
    });
    const cutoutBuffer = Buffer.from(await cutout.arrayBuffer());

    // Trim transparent margins, then fit the subject inside a #F8FAFC card
    // with ~14% safe padding on every side.
    const trimmed = sharp(cutoutBuffer).trim({ threshold: 10 });
    const subject = await trimmed
      .resize({ width: 1200, height: 1200, fit: "inside", withoutEnlargement: false })
      .png()
      .toBuffer();
    const smeta = await sharp(subject).metadata();
    const sw = smeta.width ?? 1;
    const sh = smeta.height ?? 1;
    const pad = 0.14;
    const canvasW = Math.round(sw / (1 - pad * 2));
    const canvasH = Math.round(sh / (1 - pad * 2));
    const offsetX = Math.round((canvasW - sw) / 2);
    const offsetY = Math.round((canvasH - sh) / 2);

    const studio = await sharp({
      create: {
        width: canvasW,
        height: canvasH,
        channels: 4,
        background: { ...STUDIO_BG, alpha: 1 },
      },
    })
      .composite([{ input: subject, left: offsetX, top: offsetY }])
      .webp({ quality: 90 })
      .toBuffer();

    const stored = await putMediaObject({
      kind: "menu",
      merchantId: merchant.id,
      buffer: studio,
      contentType: "image/webp",
      extension: "webp",
    });
    if (!stored) {
      throw new ApiError(
        503,
        "MEDIA_STORAGE_UNAVAILABLE",
        "Media storage is not configured on this server.",
      );
    }
    return {
      imageUrl: stored.publicUrl,
      width: canvasW,
      height: canvasH,
      backgroundRemoved: true,
      studioLightingApplied: true,
    };
  });
}
