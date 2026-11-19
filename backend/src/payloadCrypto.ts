import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import type { FastifyReply, FastifyRequest } from "fastify";
import { ApiError } from "./errors.js";
import { getInstallIdFromRequest } from "./installIdentity.js";

const ENC_HEADER = "x-vonix-enc";
const ENC_KEY_CONTEXT = "vonix-payload-enc:v1:";

export function payloadKeyFor(installId: string | null): Buffer {
  return createHash("sha256").update(`${ENC_KEY_CONTEXT}${installId ?? "anonymous"}`).digest();
}

export function requestInstallId(request: FastifyRequest): string | null {
  try {
    return getInstallIdFromRequest(request);
  } catch {
    return null;
  }
}

export function wantsEncryptedResponse(request: FastifyRequest): boolean {
  return request.headers[ENC_HEADER] === "response";
}

export function encryptPayload(plaintext: string, key: Buffer): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return JSON.stringify({
    v: 1,
    iv: iv.toString("base64"),
    tag: tag.toString("base64"),
    ct: ciphertext.toString("base64"),
  });
}

export function decryptPayload(envelopeJson: string, key: Buffer): string {
  let envelope: { v?: number; iv?: string; tag?: string; ct?: string };
  try {
    envelope = JSON.parse(envelopeJson);
  } catch {
    throw new ApiError(400, "INVALID_CIPHERTEXT", "The encrypted payload is malformed.");
  }
  if (
    envelope.v !== 1 ||
    typeof envelope.iv !== "string" ||
    typeof envelope.tag !== "string" ||
    typeof envelope.ct !== "string"
  ) {
    throw new ApiError(400, "INVALID_CIPHERTEXT", "The encrypted payload is malformed.");
  }
  try {
    const decipher = createDecipheriv(
      "aes-256-gcm",
      key,
      Buffer.from(envelope.iv, "base64"),
    );
    decipher.setAuthTag(Buffer.from(envelope.tag, "base64"));
    return Buffer.concat([
      decipher.update(Buffer.from(envelope.ct, "base64")),
      decipher.final(),
    ]).toString("utf8");
  } catch {
    throw new ApiError(400, "DECRYPTION_FAILED", "The encrypted payload could not be authenticated.");
  }
}

export function sendEncryptedJson(
  reply: FastifyReply,
  request: FastifyRequest,
  body: unknown,
): FastifyReply {
  const key = payloadKeyFor(requestInstallId(request));
  const plaintext = typeof body === "string" ? body : JSON.stringify(body);
  return reply
    .type("application/json; charset=utf-8")
    .header("x-vonix-enc", "response")
    .send(encryptPayload(plaintext, key));
}
