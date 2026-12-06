import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
} from "node:crypto";
import { env } from "./config.js";

const FIELD_PREFIX = "v1:";

function fieldEncryptionKey(): Buffer {
  const material =
    env.ENCRYPTION_MASTER_KEY ??
    `${env.JWT_ACCESS_SECRET}:vonix-field-encryption:v1`;
  return createHash("sha256").update(material).digest();
}

function isEncrypted(value: string): boolean {
  return value.startsWith(FIELD_PREFIX);
}

/**
 * AES-256-GCM encryption for sensitive PII fields persisted in neondb
 * (owner IDs, tax IDs). Output format: v1.{iv}.{tag}.{ciphertext}
 * (base64url). decryptPII is tolerant: plaintext values pass through
 * unchanged so legacy rows keep working until rewritten.
 */
export function encryptPII(plaintext: string): string {
  if (!plaintext) return plaintext;
  if (isEncrypted(plaintext)) return plaintext;
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", fieldEncryptionKey(), iv);
  const ciphertext = Buffer.concat([
    cipher.update(plaintext, "utf8"),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  return [
    FIELD_PREFIX.slice(0, -1),
    iv.toString("base64url"),
    tag.toString("base64url"),
    ciphertext.toString("base64url"),
  ].join(".");
}

export function decryptPII(value: string | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  if (!isEncrypted(value)) return value;
  const parts = value.split(".");
  // v1.{iv}.{tag}.{ct} — ciphertext may itself contain no dots (base64url).
  if (parts.length !== 4) return value;
  try {
    const decipher = createDecipheriv(
      "aes-256-gcm",
      fieldEncryptionKey(),
      Buffer.from(parts[1]!, "base64url"),
    );
    decipher.setAuthTag(Buffer.from(parts[2]!, "base64url"));
    return Buffer.concat([
      decipher.update(Buffer.from(parts[3]!, "base64url")),
      decipher.final(),
    ]).toString("utf8");
  } catch {
    return null;
  }
}
