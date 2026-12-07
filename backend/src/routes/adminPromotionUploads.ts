import { Role } from "@prisma/client";
import type { FastifyInstance } from "fastify";
import sharp from "sharp";
import { recordAdminAudit } from "../audit.js";
import { ApiError } from "../errors.js";
import { MEDIA_KINDS, putMediaObject } from "../media/r2.js";
import { assertStaffAccess } from "../staffAccess.js";

const MARKETING_ROLES = [
  Role.SUPER_ADMIN,
  Role.ADMIN,
  Role.MARKETING_MANAGER,
  Role.MARKETING_PROMO_MANAGER,
  Role.GROWTH_PRICING,
  Role.OPERATIONS_MANAGER,
  Role.LIVE_OPS_LEAD,
] as const;
const MARKETING_ROLE_SET: ReadonlySet<Role> = new Set(MARKETING_ROLES);
const MAX_UPLOAD_BYTES = MEDIA_KINDS.campaign.maxBytes;
const FORMAT_BY_MIME = {
  "image/jpeg": ["jpeg", "jpg"],
  "image/png": ["png"],
  "image/webp": ["webp"],
} as const;

export async function adminPromotionUploadRoutes(
  app: FastifyInstance,
): Promise<void> {
  app.addHook("preHandler", async (request) => {
    await app.authenticate(request);
    await assertStaffAccess(request);
    if (!request.user.roles.some((role) => MARKETING_ROLE_SET.has(role))) {
      throw new ApiError(403, "FORBIDDEN", "Marketing access is required.");
    }
  });

  app.post("/promotions/upload-image", async (request) => {
    const file = await request.file({ limits: { fileSize: MAX_UPLOAD_BYTES } });
    if (!file) {
      throw new ApiError(400, "IMAGE_REQUIRED", "Choose an image to upload.");
    }
    const allowedFormats: readonly string[] | undefined =
      Object.hasOwn(FORMAT_BY_MIME, file.mimetype)
      ? FORMAT_BY_MIME[file.mimetype as keyof typeof FORMAT_BY_MIME]
      : undefined;
    if (!allowedFormats) {
      throw new ApiError(
        415,
        "UNSUPPORTED_IMAGE",
        "Upload a JPEG, PNG, or WebP image.",
      );
    }

    const buffer = await file.toBuffer();
    const metadata = await sharp(buffer, { failOn: "warning" }).metadata();
    if (
      !metadata.width ||
      !metadata.height ||
      !allowedFormats.includes(metadata.format ?? "")
    ) {
      throw new ApiError(
        415,
        "INVALID_IMAGE",
        "The uploaded file does not match its image format.",
      );
    }

    const optimized = await sharp(buffer, { failOn: "warning" })
      .rotate()
      .resize({
        width: 1800,
        height: 1200,
        fit: "inside",
        withoutEnlargement: true,
      })
      .webp({ quality: 88 })
      .toBuffer({ resolveWithObject: true });
    if (optimized.info.width < 1 || optimized.info.height < 1) {
      throw new ApiError(415, "INVALID_IMAGE", "The uploaded image is empty.");
    }

    const stored = await putMediaObject({
      kind: "campaign",
      merchantId: "ops",
      buffer: optimized.data,
      contentType: "image/webp",
      extension: "webp",
    });
    if (!stored) {
      throw new ApiError(
        503,
        "MEDIA_STORAGE_UNAVAILABLE",
        "Campaign image storage is not configured.",
      );
    }

    await recordAdminAudit(request, {
      action: "promotion.image.upload",
      entityType: "CampaignImage",
      entityId: stored.key,
      metadata: {
        contentType: "image/webp",
        width: optimized.info.width,
        height: optimized.info.height,
        bytes: optimized.data.length,
      },
    });
    return {
      imageUrl: stored.publicUrl,
      width: optimized.info.width,
      height: optimized.info.height,
      contentType: "image/webp",
    };
  });
}
