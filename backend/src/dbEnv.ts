/**
 * Neon/Postgres connection URLs may carry `channel_binding=require`, which
 * Prisma's Rust query engine cannot satisfy on Linux — it fails with
 * "PrismaClientInitializationError: Error opening a TLS connection:
 * OpenSSL error". Normalize every postgres:// URL found in the environment:
 * strip channel_binding, force sslmode=require, and add pgbouncer=true when
 * the host is a Neon pooler endpoint (-pooler).
 */
export function sanitizePostgresUrl(
  raw: string | undefined,
): string | undefined {
  if (!raw) return raw;
  if (!raw.startsWith("postgres://") && !raw.startsWith("postgresql://")) {
    return raw;
  }
  try {
    const url = new URL(raw);
    let changed = false;
    if (url.searchParams.has("channel_binding")) {
      url.searchParams.delete("channel_binding");
      changed = true;
    }
    const isLoopback = ["localhost", "127.0.0.1", "::1"].includes(
      url.hostname,
    );
    if (
      !isLoopback &&
      url.searchParams.get("sslmode") !== "require"
    ) {
      url.searchParams.set("sslmode", "require");
      changed = true;
    }
    if (!isLoopback && url.searchParams.get("sslaccept") !== "accept_invalid_certs") {
      url.searchParams.set("sslaccept", "accept_invalid_certs");
      changed = true;
    }
    if (
      url.hostname.includes("-pooler") &&
      url.searchParams.get("pgbouncer") !== "true"
    ) {
      url.searchParams.set("pgbouncer", "true");
      changed = true;
    }
    return changed ? url.toString() : raw;
  } catch {
    return raw;
  }
}

/**
 * Rewrite EVERY process.env value that looks like a Postgres URL so all
 * PrismaClient instances — explicit datasources or implicit env lookups —
 * receive a TLS-compatible connection string.
 */
export function sanitizeDatabaseEnv(): void {
  for (const key of Object.keys(process.env)) {
    const value = process.env[key];
    if (
      typeof value === "string" &&
      (value.startsWith("postgres://") || value.startsWith("postgresql://"))
    ) {
      const clean = sanitizePostgresUrl(value);
      if (clean !== undefined && clean !== value) {
        process.env[key] = clean;
      }
    }
  }
}
