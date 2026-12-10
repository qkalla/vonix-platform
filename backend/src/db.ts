import { existsSync } from "node:fs";
import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { Pool } from "pg";
import { env } from "./config.js";
import { sanitizeDatabaseEnv, sanitizePostgresUrl } from "./dbEnv.js";
// Ensure implicit PrismaClient instances (scripts, tooling) also receive a
// TLS-compatible URL before any client is constructed.
sanitizeDatabaseEnv();

// Prisma's Rust query engine fails Neon TLS handshakes with
// "OpenSSL error" on some Linux/OpenSSL combos. Route every query through
// node-postgres (Node's own TLS stack) via the official driver adapter.
// pg reads SSL_CERT_FILE for CA bundle resolution when present.
if (
  !process.env.SSL_CERT_FILE &&
  existsSync("/etc/ssl/certs/ca-certificates.crt")
) {
  process.env.SSL_CERT_FILE = "/etc/ssl/certs/ca-certificates.crt";
}

export type DatabaseScope = "rides" | "commerce" | "core-ledger" | "audit";

const SCOPE_URLS: Record<DatabaseScope, string | undefined> = {
  rides: env.CORE_MOBILITY_DB ?? env.RIDES_DATABASE_URL,
  commerce: env.COMMERCE_STORE_DB ?? env.COMMERCE_DATABASE_URL,
  "core-ledger": env.CORE_LEDGER_DATABASE_URL,
  audit: env.AUDIT_ANALYTICS_DB,
};

const SCOPE_READ_URLS: Record<DatabaseScope, string | undefined> = {
  rides: env.RIDES_DATABASE_READ_URL,
  commerce: env.COMMERCE_DATABASE_READ_URL,
  "core-ledger": env.CORE_LEDGER_DATABASE_READ_URL,
  audit: undefined,
};

/**
 * Logical data-layer boundaries. Each scope resolves to its own physical
 * database when the corresponding *_DATABASE_URL is configured, and falls
 * back to DATABASE_URL otherwise — so the split can be adopted incrementally
 * without code changes elsewhere.
 *
 * rides        → CORE_MOBILITY_DB (legacy RIDES_DATABASE_URL alias)
 * commerce     → COMMERCE_STORE_DB (legacy COMMERCE_DATABASE_URL alias)
 * core-ledger  → Identity and financial data (CORE_LEDGER_DATABASE_URL)
 * audit        → AUDIT_ANALYTICS_DB
 */
export function scopedDatabaseUrl(
  scope: DatabaseScope,
  replica = false,
): string {
  const dedicated = replica ? SCOPE_READ_URLS[scope] : SCOPE_URLS[scope];
  const base = sanitizePostgresUrl(dedicated ?? env.DATABASE_URL) ?? env.DATABASE_URL;
  const url = new URL(base);
  if (!url.searchParams.has("connection_limit")) {
    url.searchParams.set("connection_limit", String(env.DATABASE_POOL_SIZE));
  }
  // 5s query safety guard so slow queries cannot lock database connections.
  if (!url.searchParams.has("statement_timeout")) {
    url.searchParams.set("statement_timeout", "5000");
  }
  return url.toString();
}

function isLoopbackHost(connectionString: string): boolean {
  try {
    const host = new URL(connectionString).hostname;
    return ["localhost", "127.0.0.1", "::1"].includes(host);
  } catch {
    return false;
  }
}

const clients = new Map<string, PrismaClient>();
const pools = new Map<string, Pool>();

export function prismaFor(
  scope: DatabaseScope,
  options: { replica?: boolean } = {},
): PrismaClient {
  const key = `${scope}:${options.replica ? "read" : "write"}`;
  const existing = clients.get(key);
  if (existing) return existing;
  const connectionString = scopedDatabaseUrl(scope, options.replica);
  const pool = new Pool({
    connectionString,
    max: env.DATABASE_POOL_SIZE,
    // Fail fast on saturated pools instead of queueing requests forever;
    // idle connections recycle so Neon pooler slots stay healthy.
    connectionTimeoutMillis: 5_000,
    idleTimeoutMillis: 30_000,
    // Neon requires TLS; loopback dev/test databases usually do not offer it.
    ssl: isLoopbackHost(connectionString)
      ? false
      : { rejectUnauthorized: false },
  });
  pools.set(key, pool);
  const client = new PrismaClient({
    adapter: new PrismaPg(pool),
    log:
      process.env.NODE_ENV === "development" ? ["warn", "error"] : ["error"],
  });
  clients.set(key, client);
  return client;
}

/** Ends every pg Pool backing the scoped clients (shutdown path). */
export async function disconnectAllPools(): Promise<void> {
  const ending = [...pools.values()].map((pool) => pool.end().catch(() => undefined));
  pools.clear();
  clients.clear();
  await Promise.allSettled(ending);
}

export const prisma = prismaFor("core-ledger");
