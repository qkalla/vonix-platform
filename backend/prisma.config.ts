import { defineConfig } from "prisma/config";
import { config as loadDotenv } from "dotenv";
import { fileURLToPath } from "node:url";

// A prisma.config.ts presence makes the CLI skip its automatic .env loading,
// so load backend/.env explicitly before anything reads process.env.
loadDotenv({ path: fileURLToPath(new URL("./.env", import.meta.url)) });

// Runs before any prisma CLI command (migrate deploy, generate, ...).
// Neon URLs can carry channel_binding=require, which Prisma's Rust engine
// cannot satisfy on Linux ("OpenSSL error" during TLS handshake). Strip it
// while preserving sslmode=require and all other parameters.
for (const key of ["DATABASE_URL", "DIRECT_URL"] as const) {
  const value = process.env[key];
  if (!value) continue;
  try {
    const url = new URL(value);
    if (url.searchParams.has("channel_binding")) {
      url.searchParams.delete("channel_binding");
      process.env[key] = url.toString();
    }
  } catch {
    // Leave malformed URLs untouched — Prisma will report them itself.
  }
}

export default defineConfig({
  schema: "prisma/schema.prisma",
});
