import { randomUUID } from "node:crypto";
import {
  HeadBucketCommand,
  S3Client,
  GetObjectCommand,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { PutObjectCommand } from "@aws-sdk/client-s3";

/**
 * Cloudflare R2 presigned uploads for merchant media (logos, banners, menu
 * photos) served from media.vonixride.live. All config comes from env; when
 * unset the module reports disabled and routes return 503.
 */

export type MediaKind = "logo" | "banner" | "menu" | "campaign" | "document";

const MEDIA_CONTENT_TYPES = ["image/webp", "image/jpeg", "image/png"];

export const MEDIA_KINDS: Record<MediaKind, { prefix: string; contentTypes: string[]; maxBytes: number }> = {
  logo: { prefix: "merchants/logos", contentTypes: MEDIA_CONTENT_TYPES, maxBytes: 2 * 1024 * 1024 },
  banner: { prefix: "merchants/banners", contentTypes: MEDIA_CONTENT_TYPES, maxBytes: 4 * 1024 * 1024 },
  menu: { prefix: "merchants/menu", contentTypes: MEDIA_CONTENT_TYPES, maxBytes: 3 * 1024 * 1024 },
  campaign: { prefix: "campaigns", contentTypes: MEDIA_CONTENT_TYPES, maxBytes: 5 * 1024 * 1024 },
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

export async function pingObjectStorage(): Promise<{
  ok: boolean;
  configured: boolean;
  provider: string;
  latencyMs: number | null;
  bucket: string | null;
}> {
  const s3 = getClient();
  const cfg = r2Config();
  if (!s3 || !cfg) {
    return {
      ok: false,
      configured: false,
      provider: "Cloudflare R2 not configured",
      latencyMs: null,
      bucket: null,
    };
  }
  const startedAt = Date.now();
  try {
    await s3.send(new HeadBucketCommand({ Bucket: cfg.bucket }));
    return {
      ok: true,
      configured: true,
      provider: "Cloudflare R2",
      latencyMs: Date.now() - startedAt,
      bucket: cfg.bucket,
    };
  } catch {
    return {
      ok: false,
      configured: true,
      provider: "Cloudflare R2",
      latencyMs: Date.now() - startedAt,
      bucket: cfg.bucket,
    };
  }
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

/**
 * Server-side write for media the API itself produces (e.g. studio-photo
 * background removal). Returns the permanent public URL.
 */
export async function putMediaObject(input: {
  kind: MediaKind;
  merchantId: string;
  buffer: Buffer;
  contentType: string;
  extension: string;
}): Promise<{ key: string; publicUrl: string } | null> {
  const s3 = getClient();
  const cfg = r2Config();
  if (!s3 || !cfg) return null;
  const spec = MEDIA_KINDS[input.kind];
  if (!spec.contentTypes.includes(input.contentType)) return null;
  const safeExt = input.extension.replace(/[^a-z0-9]/g, "").slice(0, 5) || "bin";
  const key = `${spec.prefix}/${input.merchantId}/${Date.now()}-${randomUUID()}.${safeExt}`;
  await s3.send(
    new PutObjectCommand({
      Bucket: cfg.bucket,
      Key: key,
      Body: input.buffer,
      ContentType: input.contentType,
    }),
  );
  const publicUrl = mediaPublicUrl(key);
  if (!publicUrl) return null;
  return { key, publicUrl };
}

/**
 * Permanent KYC vault: documents live under the private `kyc-vault/`
 * prefix — never publicly addressable. Access only via short-lived
 * admin-authenticated signed GET URLs.
 */
export const KYC_VAULT_PREFIX = "kyc-vault";

export async function createPresignedKycUpload(input: {
  userId: string;
  kind: string;
  contentType: string;
  extension: string;
}): Promise<{ uploadUrl: string; key: string; expiresIn: number } | null> {
  const s3 = getClient();
  const cfg = r2Config();
  if (!s3 || !cfg) return null;
  const allowed = ["image/jpeg", "image/png", "image/webp", "video/mp4"];
  if (!allowed.includes(input.contentType)) return null;
  const safeExt = input.extension.replace(/[^a-z0-9]/g, "").slice(0, 5) || "bin";
  const key = `${KYC_VAULT_PREFIX}/${input.userId}/${randomUUID()}.${safeExt}`;
  const command = new PutObjectCommand({
    Bucket: cfg.bucket,
    Key: key,
    ContentType: input.contentType,
  });
  const uploadUrl = await getSignedUrl(s3, command, { expiresIn: 300 });
  return { uploadUrl, key, expiresIn: 300 };
}

/**
 * Allowlist of document prefixes eligible for signed download. Keeps OPS
 * thumbnail staff review (and any other createKycSignedDownload caller)
 * restricted to legitimate document storage paths while rejecting path
 * traversal (`..`) and absolute/leading-slash keys.
 */
const DOCUMENT_DOWNLOAD_PREFIXES = [
  "kyc-vault/",
  "merchants/docs/",
  "driver-documents/",
  "merchant-documents/",
  "courier-documents/",
] as const;

function isAllowedDocumentKey(key: string): boolean {
  if (!key || typeof key !== "string") return false;
  // Reject path traversal and absolute/root-relative keys.
  if (key.includes("..")) return false;
  if (key.startsWith("/")) return false;
  return DOCUMENT_DOWNLOAD_PREFIXES.some((prefix) => key.startsWith(prefix));
}

/** 5-minute signed GET for staff review of vaulted or partner documents.
 *  Only the allowlisted document prefixes are signable; every other key is
 *  rejected so OPS thumbnails never leak arbitrary R2 objects via a bare
 *  presigned URL.
 */
export async function createKycSignedDownload(key: string): Promise<string | null> {
  const s3 = getClient();
  const cfg = r2Config();
  if (!s3 || !cfg) return null;
  if (!isAllowedDocumentKey(key)) return null;
  const command = new GetObjectCommand({ Bucket: cfg.bucket, Key: key });
  return getSignedUrl(s3, command, { expiresIn: 300 });
}

/**
 * Server-side write into the private kyc-vault prefix (already-encrypted
 * payloads). Returns the object key, or null when R2 is not configured.
 */
export async function putKycVaultObject(input: {
  key: string;
  body: Buffer;
  contentType: string;
}): Promise<string | null> {
  const s3 = getClient();
  const cfg = r2Config();
  if (!s3 || !cfg) return null;
  if (!input.key.startsWith(`${KYC_VAULT_PREFIX}/`)) return null;
  await s3.send(
    new PutObjectCommand({
      Bucket: cfg.bucket,
      Key: input.key,
      Body: input.body,
      ContentType: input.contentType,
    }),
  );
  return input.key;
}
