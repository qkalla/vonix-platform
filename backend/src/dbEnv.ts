/**
 * Neon/Postgres connection URLs may carry `channel_binding=require`, which
 * Prisma's Rust query engine cannot satisfy on Linux — it fails with
 * "PrismaClientInitializationError: Error opening a TLS connection:
 * OpenSSL error". Strip that single parameter while preserving sslmode and
 * every other setting.
 */
export function sanitizePostgresUrl(
  raw: string | undefined,
): string | undefined {
  if (!raw) return raw;
  try {
    const url = new URL(raw);
    if (!url.searchParams.has("channel_binding")) return raw;
    url.searchParams.delete("channel_binding");
    return url.toString();
  } catch {
    return raw;
  }
}

const SANITIZED_KEYS = ["DATABASE_URL", "DIRECT_URL"] as const;

/**
 * Rewrite process.env in place so every PrismaClient — including ones that
 * read the datasource URL from the environment implicitly — gets a URL the
 * query engine can actually open.
 */
export function sanitizeDatabaseEnv(): void {
  for (const key of SANITIZED_KEYS) {
    const value = process.env[key];
    if (value === undefined) continue;
    const clean = sanitizePostgresUrl(value);
    if (clean !== undefined && clean !== value) {
      process.env[key] = clean;
    }
  }
}
