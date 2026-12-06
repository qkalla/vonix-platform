import { createRemoteJWKSet, jwtVerify } from "jose";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { env } from "./config.js";
import { ApiError } from "./errors.js";

const OPS_PATH = /^\/(?:api\/)?(?:v1\/)?(?:admin|ops)(?:\/|$)/;
const ASSERTION_HEADER = "cf-access-jwt-assertion";

function isOpsPath(url: string): boolean {
  return OPS_PATH.test(url.split("?")[0] ?? "/");
}

/**
 * Cloudflare Access edge verification for VONIX OPS. Active only when
 * CF_ACCESS_TEAM_DOMAIN and CF_ACCESS_AUD are configured; verifies the
 * Cf-Access-Jwt-Assertion JWT against the team JWKS so ops endpoints are
 * unreachable unless the request passed Cloudflare Access.
 */
export async function cfAccessGuard(request: FastifyRequest): Promise<void> {
  if (!env.CF_ACCESS_TEAM_DOMAIN || !env.CF_ACCESS_AUD) return;
  if (!isOpsPath(request.url)) return;
  const assertion = request.headers[ASSERTION_HEADER];
  if (typeof assertion !== "string" || !assertion) {
    throw new ApiError(
      403,
      "CF_ACCESS_REQUIRED",
      "This endpoint requires Cloudflare Access.",
    );
  }
  try {
    const teamDomain = env.CF_ACCESS_TEAM_DOMAIN.replace(/\/+$/, "");
    const jwks = createRemoteJWKSet(
      new URL(`${teamDomain}/cdn-cgi/access/certs`),
    );
    await jwtVerify(assertion, jwks, {
      issuer: teamDomain,
      audience: env.CF_ACCESS_AUD,
    });
  } catch {
    throw new ApiError(
      403,
      "CF_ACCESS_INVALID",
      "The Cloudflare Access assertion is invalid or expired.",
    );
  }
}

export function registerCfAccessGuard(app: FastifyInstance): void {
  app.addHook("preHandler", cfAccessGuard);
}
