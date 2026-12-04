import { S3Client } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { PutObjectCommand } from "@aws-sdk/client-s3";

/**
 * Cloudflare R2 presigned uploads for merchant media (logos, banners, menu
 * photos) served from media.vonixride.live. All config comes from env; when
 * unset the module reports disabled and routes return 503.
 */

export type MediaKind = "logo" | "banner" | "menu" | "document";

export const MEDIA_KINDS: Record<MediaKind, { prefix: string; contentTypes: string[]; maxBytes: number }> = {
  logo: { prefix: "merchants/logos", contentTypes: ["image/webp"], maxBytes: 2 * 1024 * 1024 },
  banner: { prefix: "merchants/banners", contentTypes: ["image/webp"], maxBytes: 4 * 1024 * 1024 },
  menu: { prefix: "merchants/menu", contentTypes: ["image/webp"], maxBytes: 3 * 1024 * 1024 },
  document: { prefix: "merchants/docs", contentTypes: ["application/pdf", "image/webp", "image/jpeg", "image/png"], maxBytes: 8 * 1024 * 1024 },
};

let client: S3Client | null = null;

export function r2Config(): {
  endpoint: string;
  bucket: string;
  publicUrl: string;
} | null {
  const accountId = process.env.R2_ACCOUNT_ID;
  const accessKeyId = process.env.R2_ACCESS_KEY_ID;
  const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY;
  const bucket = process.env.R2_BUCKET_NAME;
  if (!accountId || !accessKeyId || !secretAccessKey || !bucket) return null;
  const endpoint =
    process.env.R2_S3_ENDPOINT ??
    `https://${accountId}.r2.cloudflarestorage.com`;
  const publicUrl =
    process.env.R2_PUBLIC_URL ?? `https://media.vonixride.live`;
  return { endpoint, bucket, publicUrl };
}

function getClient(): S3Client | null {
  const cfg = r2Config();
  if (!cfg) return null;
  if (!client) {
    client = new S3Client({
      region: "auto",
      endpoint: cfg.endpoint,
      credentials: {
        accessKeyId: process.env.R2_ACCESS_KEY_ID ?? "",
        secretAccessKey: process.env.R2_SECRET_ACCESS_KEY ?? "",
      },
    });
  }
  return client;
}

export function mediaPublicUrl(key: string): string | null {
  const cfg = r2Config();
  if (!cfg) return null;
  return `${cfg.publicUrl.replace(/\/+$/, "")}/${key}`;
}

export async function createPresignedUpload(input: {
  kind: MediaKind;
  merchantId: string;
  fileName: string;
  contentType: string;
}): Promise<{ uploadUrl: string; publicUrl: string; key: string; expiresIn: number } | null> {
  const s3 = getClient();
  const cfg = r2Config();
  if (!s3 || !cfg) return null;
  const spec = MEDIA_KINDS[input.kind];
  if (!spec.contentTypes.includes(input.contentType)) return null;
  const safeName = input.fileName
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(-60);
  const key = `${spec.prefix}/${input.merchantId}/${Date.now()}-${safeName || "upload"}`;
  const command = new PutObjectCommand({
    Bucket: cfg.bucket,
    Key: key,
    ContentType: input.contentType,
  });
  const uploadUrl = await getSignedUrl(s3, command, { expiresIn: 300 });
  const publicUrl = mediaPublicUrl(key);
  if (!publicUrl) return null;
  return { uploadUrl, publicUrl, key, expiresIn: 300 };
}
