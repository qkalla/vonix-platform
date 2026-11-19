import { createHash } from "node:crypto";
import type { FastifyRequest } from "fastify";
import { ApiError } from "./errors.js";
import { acquireIdempotencyKey } from "./redis.js";

export async function requireIdempotencyKey(
  request: FastifyRequest,
  scope: string,
): Promise<void> {
  const header = request.headers["x-idempotency-key"];
  const key = Array.isArray(header) ? header[0] : header;
  const fingerprint = createHash("sha256")
    .update(JSON.stringify(request.body ?? null))
    .digest("hex");
  try {
    await acquireIdempotencyKey({
      userId: request.user.sub,
      scope,
      key,
      fingerprint,
    });
  } catch (error) {
    if (error instanceof Error && error.message.startsWith("A valid ")) {
      throw new ApiError(400, "IDEMPOTENCY_KEY_REQUIRED", error.message);
    }
    if (
      error instanceof Error &&
      error.message.startsWith("This idempotency key was already used")
    ) {
      throw new ApiError(409, "IDEMPOTENCY_KEY_REUSED", error.message);
    }
    if (
      error instanceof Error &&
      error.message.startsWith("This request has already been submitted")
    ) {
      throw new ApiError(409, "DUPLICATE_REQUEST", error.message);
    }
    throw error;
  }
}
