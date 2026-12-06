import { PrismaClient } from "@prisma/client";
import { env } from "./config.js";
import { sanitizeDatabaseEnv, sanitizePostgresUrl } from "./dbEnv.js";

// Ensure implicit PrismaClient instances (scripts, tooling) also receive a
// TLS-compatible URL before any client is constructed.
sanitizeDatabaseEnv();

export type DatabaseScope = "rides" | "commerce" | "core-ledger";

const SCOPE_URLS: Record<DatabaseScope, string | undefined> = {
  rides: env.RIDES_DATABASE_URL,
  commerce: env.COMMERCE_DATABASE_URL,
  "core-ledger": env.CORE_LEDGER_DATABASE_URL,
};

const SCOPE_READ_URLS: Record<DatabaseScope, string | undefined> = {
  rides: env.RIDES_DATABASE_READ_URL,
  commerce: env.COMMERCE_DATABASE_READ_URL,
  "core-ledger": env.CORE_LEDGER_DATABASE_READ_URL,
};

/**
 * Logical data-layer boundaries. Each scope resolves to its own physical
 * database when the corresponding *_DATABASE_URL is configured, and falls
 * back to DATABASE_URL otherwise — so the split can be adopted incrementally
 * without code changes elsewhere.
 *
 *   rides        → Order ride/telemetry lifecycle rows (Order, DriverProfile
 *                  location/availability, dispatch state)
 *   commerce     → Merchant catalog, baskets, food/grocery/pharmacy orders
 *   core-ledger  → Identity (User/Account), wallets, ledger, settlements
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
  return url.toString();
}

const clients = new Map<string, PrismaClient>();

export function prismaFor(
  scope: DatabaseScope,
  options: { replica?: boolean } = {},
): PrismaClient {
  const key = `${scope}:${options.replica ? "read" : "write"}`;
  const existing = clients.get(key);
  if (existing) return existing;
  const client = new PrismaClient({
    datasources: { db: { url: scopedDatabaseUrl(scope, options.replica) } },
    log:
      process.env.NODE_ENV === "development" ? ["warn", "error"] : ["error"],
  });
  clients.set(key, client);
  return client;
}

export const prisma = prismaFor("core-ledger");
