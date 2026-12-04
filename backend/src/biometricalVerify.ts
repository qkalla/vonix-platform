import { createPublicKey, verify as cryptoVerify } from "node:crypto";
import { env } from "./config.js";
import { ApiError } from "./errors.js";

/**
 * Client for the self-hosted `biometrical-verify` engine
 * (services/biometrical-verify/). All KYC media is processed inside our
 * own infrastructure — no external vendor sees ID scans or selfies.
 *
 * Env:
 *  - BIOMETRICAL_VERIFY_URL      e.g. http://biometrical-verify:8000
 *  - BIOMETRICAL_VERIFY_API_KEY  bearer token
 *  - BIOMETRICAL_VERIFY_PUBLIC_KEY  Ed25519 public key (PEM or base64 DER)
 *    used to verify signed decision receipts.
 */

export function biometricalVerifyConfigured(): boolean {
  return Boolean(process.env.BIOMETRICAL_VERIFY_URL);
}

function engineUrl(path: string): string {
  const base = (process.env.BIOMETRICAL_VERIFY_URL ?? "").replace(/\/+$/, "");
  return `${base}${path}`;
}

function authHeaders(): Record<string, string> {
  const key = process.env.BIOMETRICAL_VERIFY_API_KEY;
  return {
    "content-type": "application/json",
    ...(key ? { authorization: `Bearer ${key}` } : {}),
  };
}

export type EngineChallenge = {
  challengeId: string;
  nonce: string;
  videoSeconds: number;
  expiresAt: string;
};

export type EngineDecision = {
  result: "APPROVE" | "REJECT" | "REVIEW";
  reason?: string;
  scores?: {
    idQuality?: number;
    blur?: number;
    glare?: number;
    livenessPassive?: number;
    livenessActive?: number;
    deepfake?: number;
    faceMatch?: number;
  };
  receiptId?: string;
  signature?: string;
  payload?: string;
};

export async function createVerificationChallenge(): Promise<EngineChallenge> {
  let response: Response;
  try {
    response = await fetch(engineUrl("/v1/challenges"), {
      method: "POST",
      headers: authHeaders(),
      body: JSON.stringify({ videoSeconds: 4, challenge: "blink" }),
      signal: AbortSignal.timeout(8_000),
    });
  } catch {
    throw new ApiError(503, "VERIFY_ENGINE_UNAVAILABLE", "Verification engine is unavailable.");
  }
  if (!response.ok) {
    throw new ApiError(502, "VERIFY_ENGINE_ERROR", "Verification engine rejected the challenge.");
  }
  const body = (await response.json()) as Partial<EngineChallenge>;
  if (!body.challengeId || !body.nonce) {
    throw new ApiError(502, "VERIFY_ENGINE_INVALID", "Verification engine returned an invalid challenge.");
  }
  return {
    challengeId: body.challengeId,
    nonce: body.nonce,
    videoSeconds: body.videoSeconds ?? 4,
    expiresAt: body.expiresAt ?? new Date(Date.now() + 10 * 60_000).toISOString(),
  };
}

/** Verify an Ed25519-signed decision receipt when a public key is set. */
export function verifyDecisionReceipt(
  decision: EngineDecision,
): boolean {
  const publicKeyPem = process.env.BIOMETRICAL_VERIFY_PUBLIC_KEY;
  if (!publicKeyPem || !decision.signature || !decision.payload) return false;
  try {
    const key =
      publicKeyPem.includes("BEGIN")
        ? createPublicKey(publicKeyPem)
        : createPublicKey({
            key: Buffer.from(publicKeyPem, "base64"),
            format: "der",
            type: "spki",
          });
    return cryptoVerify(
      null,
      Buffer.from(decision.payload, "utf8"),
      key,
      Buffer.from(decision.signature, "base64"),
    );
  } catch {
    return false;
  }
}

export async function submitVerificationAnalysis(input: {
  challengeId: string;
  nonce: string;
  userId: string;
  kind: string;
  imageBase64?: string;
  selfieVideoBase64?: string;
  tin?: string;
  plateNumber?: string;
  sha256?: string;
  phash?: string;
}): Promise<EngineDecision> {
  let response: Response;
  try {
    response = await fetch(engineUrl("/v1/analyze"), {
      method: "POST",
      headers: authHeaders(),
      body: JSON.stringify(input),
      signal: AbortSignal.timeout(60_000),
    });
  } catch {
    throw new ApiError(503, "VERIFY_ENGINE_UNAVAILABLE", "Verification engine is unavailable.");
  }
  if (!response.ok) {
    throw new ApiError(502, "VERIFY_ENGINE_ERROR", "Verification analysis failed.");
  }
  const decision = (await response.json()) as EngineDecision;
  if (!["APPROVE", "REJECT", "REVIEW"].includes(decision.result)) {
    throw new ApiError(502, "VERIFY_ENGINE_INVALID", "Verification engine returned an invalid decision.");
  }
  if (
    process.env.BIOMETRICAL_VERIFY_PUBLIC_KEY &&
    !verifyDecisionReceipt(decision)
  ) {
    throw new ApiError(502, "VERIFY_RECEIPT_INVALID", "Verification receipt signature is invalid.");
  }
  return decision;
}
