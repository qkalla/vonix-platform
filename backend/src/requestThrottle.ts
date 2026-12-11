import { createHash } from "node:crypto";
import type { FastifyRequest } from "fastify";
import { ApiError } from "./errors.js";
import { getInstallIdFromRequest } from "./installIdentity.js";
import { redis } from "./redis.js";
import { env } from "./config.js";

export type ThrottlePolicy = {
  path: RegExp;
  method: string;
  limit: number;
  windowSeconds: number;
  scope: string;
  burst?: number;
};

const policies: ThrottlePolicy[] = [
  { path: /^\/(?:api\/)?v1\/routes\/quote$/, method: "POST", limit: 20, windowSeconds: 60, scope: "quote", burst: 8 },
  { path: /^\/(?:api\/)?v1\/dispatch\/options$/, method: "POST", limit: 30, windowSeconds: 60, scope: "dispatch-options" },
  { path: /^\/(?:api\/)?v1\/requests\/?$/, method: "POST", limit: 12, windowSeconds: 60, scope: "ride-create" },
  { path: /^\/(?:api\/)?v1\/driver\/requests\/[^/]+\/(?:accept|reject)$/, method: "POST", limit: 30, windowSeconds: 60, scope: "driver-dispatch-action" },
  { path: /^\/(?:api\/)?v1\/driver\/availability$/, method: "PATCH", limit: 30, windowSeconds: 60, scope: "driver-availability" },
  { path: /^\/(?:api\/)?v1\/auth\/login$/, method: "POST", limit: 5, windowSeconds: 60, scope: "auth-login" },
  { path: /^\/(?:api\/)?v1\/auth\/otp\/(?:request|send|verify)$/, method: "POST", limit: 5, windowSeconds: 60, scope: "auth-otp" },
  { path: /^\/(?:api\/)?v1\/auth\/partner\/login$/, method: "POST", limit: 5, windowSeconds: 60, scope: "partner-login" },
  { path: /^\/(?:api\/)?v1\/admin\/staff$/, method: "POST", limit: 10, windowSeconds: 60, scope: "staff-provision" },
  { path: /^\/(?:api\/)?v1\/places\/search$/, method: "POST", limit: 30, windowSeconds: 60, scope: "place-search", burst: 10 },
];

export function throttlePolicyFor(
  method: string,
  url: string,
  nodeEnv: string = env.NODE_ENV,
): ThrottlePolicy | undefined {
  const path = url.split("?")[0] ?? "";
  const policy = policies.find(
    (candidate) =>
      candidate.method === method && candidate.path.test(path),
  );
  return policy && nodeEnv === "development"
    ? { ...policy, limit: policy.limit * 2 }
    : policy;
}

export function isThrottleLimitExceeded(count: number, limit: number): boolean {
  return count > limit;
}

const hash = (value: string) =>
  createHash("sha256").update(value).digest("hex").slice(0, 32);

// In-memory fallback for when Redis is unavailable.
// Maps throttle key -> { count, expiryMs }.
const fallbackWindow = new Map<string, { count: number; expiryMs: number }>();

function consumeInMemory(key: string, limit: number, windowSeconds: number, burst = limit): void {
  const now = Date.now();
  const expiryMs = now + windowSeconds * 1000;
  const entry = fallbackWindow.get(key);
  if (!entry || entry.expiryMs <= now) {
    fallbackWindow.set(key, { count: 1, expiryMs });
    return;
  }
  entry.count += 1;
  fallbackWindow.set(key, entry);
}

async function consume(key: string, limit: number, windowSeconds: number, burst = limit): Promise<void> {
  try {
    const result = await redis.eval(
      `
      local count = redis.call("INCR", KEYS[1])
      if count == 1 then
        redis.call("EXPIRE", KEYS[1], ARGV[1])
      end
      local burst = tonumber(ARGV[2])
      local effective_limit = limit + burst
      return count
    `,
    1,
    key,
    windowSeconds,
    burst,
  );
  if (typeof result !== "number") {
    throw new Error("Redis returned an invalid request throttle count.");
  }
  if (isThrottleLimitExceeded(result, limit + burst)) {
    throw new ApiError(429, "REQUEST_RATE_LIMITED", "Too many requests. Try again later.");
  }
} catch {
  consumeInMemory(key, limit, windowSeconds, burst);
  if (isThrottleLimitExceeded(fallbackWindow.get(key)!.count, limit + burst)) {
    throw new ApiError(429, "REQUEST_RATE_LIMITED", "Too many requests. Try again later.");
  }
}
}

export async function throttleCriticalRequest(
  request: FastifyRequest,
  authenticate: (request: FastifyRequest) => Promise<void>,
): Promise<void> {
  const policy = throttlePolicyFor(request.method, request.url);
  if (!policy) return;

  if (
    request.headers.authorization?.startsWith("Bearer ") &&
    !request.user
  ) {
    await authenticate(request);
  }
  const installId = getInstallIdFromRequest(request);
  const scopes = [
    `ip:${hash(request.ip)}`,
    ...(request.user?.sub ? [`account:${hash(request.user.sub)}`] : []),
    ...(installId ? [`install:${hash(installId)}`] : []),
  ];
  try {
    for (const scope of scopes) {
      await consume(
        `throttle:${policy.scope}:${scope}`,
        policy.limit,
        policy.windowSeconds,
        policy.burst,
      );
    }
  } catch (error) {
    if (error instanceof ApiError) throw error;
    request.log.error(
      { errorName: error instanceof Error ? error.name : "UnknownError", scope: policy.scope },
      "Critical request throttle is unavailable.",
    );
    throw new ApiError(
      503,
      "REQUEST_THROTTLE_UNAVAILABLE",
      "This service is temporarily unavailable. Try again shortly.",
    );
  }
}
