import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomInt,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";
import { env } from "./config.js";

function encryptionKey(): Buffer {
  return createHash("sha256")
    .update(env.JWT_ACCESS_SECRET)
    .update(":vonix-store-pickup-qr:v1")
    .digest();
}

export function createPickupVerification(orderId: string): {
  pinHash: string;
  pinEncrypted: string;
  payload: string;
} {
  const pin = randomInt(0, 100_000_000).toString().padStart(8, "0");
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const ciphertext = Buffer.concat([
    cipher.update(pin, "utf8"),
    cipher.final(),
  ]);
  const pinEncrypted = [
    iv.toString("base64url"),
    cipher.getAuthTag().toString("base64url"),
    ciphertext.toString("base64url"),
  ].join(".");
  const pinHash = createHmac("sha256", env.JWT_ACCESS_SECRET)
    .update(`${orderId}:${pin}`)
    .digest("hex");
  return {
    pinHash,
    pinEncrypted,
    payload: JSON.stringify({ orderId, orderVerificationPin: pin }),
  };
}

export function decryptPickupVerificationPin(encrypted: string): string {
  const [ivEncoded, tagEncoded, ciphertextEncoded, extra] = encrypted.split(".");
  if (!ivEncoded || !tagEncoded || !ciphertextEncoded || extra !== undefined) {
    throw new Error("Stored pickup verification payload is malformed.");
  }
  const decipher = createDecipheriv(
    "aes-256-gcm",
    encryptionKey(),
    Buffer.from(ivEncoded, "base64url"),
  );
  decipher.setAuthTag(Buffer.from(tagEncoded, "base64url"));
  return Buffer.concat([
    decipher.update(Buffer.from(ciphertextEncoded, "base64url")),
    decipher.final(),
  ]).toString("utf8");
}

export function pickupVerificationMatches(
  orderId: string,
  pin: string,
  expectedHash: string,
): boolean {
  const actual = createHmac("sha256", env.JWT_ACCESS_SECRET)
    .update(`${orderId}:${pin}`)
    .digest();
  const expected = Buffer.from(expectedHash, "hex");
  return expected.length === actual.length && timingSafeEqual(actual, expected);
}
