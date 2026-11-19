import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
} from "node:crypto";
import { env } from "./config.js";

function bankingEncryptionKey(): Buffer {
  return createHash("sha256")
    .update(env.MERCHANT_BANKING_ENCRYPTION_KEY ?? env.JWT_ACCESS_SECRET)
    .update(":vonix-merchant-banking:v1")
    .digest();
}

export function normalizeAndValidateIban(value: string): string {
  const iban = value.replace(/\s+/g, "").toUpperCase();
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(iban)) {
    throw new Error("Enter a valid IBAN.");
  }
  const rearranged = `${iban.slice(4)}${iban.slice(0, 4)}`;
  let remainder = 0;
  for (const character of rearranged) {
    const digits = /[A-Z]/.test(character)
      ? String(character.charCodeAt(0) - 55)
      : character;
    for (const digit of digits) remainder = (remainder * 10 + Number(digit)) % 97;
  }
  if (remainder !== 1) throw new Error("Enter a valid IBAN.");
  return iban;
}

export function encryptBankIban(iban: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", bankingEncryptionKey(), iv);
  const ciphertext = Buffer.concat([
    cipher.update(iban, "utf8"),
    cipher.final(),
  ]);
  return [
    "v1",
    iv.toString("base64url"),
    cipher.getAuthTag().toString("base64url"),
    ciphertext.toString("base64url"),
  ].join(".");
}

export function decryptBankIban(encrypted: string): string {
  const [version, iv, tag, ciphertext, extra] = encrypted.split(".");
  if (version !== "v1" || !iv || !tag || !ciphertext || extra !== undefined) {
    throw new Error("Stored bank details are malformed.");
  }
  const decipher = createDecipheriv(
    "aes-256-gcm",
    bankingEncryptionKey(),
    Buffer.from(iv, "base64url"),
  );
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([
    decipher.update(Buffer.from(ciphertext, "base64url")),
    decipher.final(),
  ]).toString("utf8");
}
