-- Persistent 365-day sessions: device + activity metadata on RefreshSession.
--
-- Additive and idempotent: all new columns are nullable except `lastActiveAt`
-- which has a default, so `prisma migrate deploy` is safe to re-run and the
-- previous backend build keeps working before/after this migration.
ALTER TABLE "RefreshSession" ADD COLUMN IF NOT EXISTS "deviceName" TEXT;
ALTER TABLE "RefreshSession" ADD COLUMN IF NOT EXISTS "deviceModel" TEXT;
ALTER TABLE "RefreshSession" ADD COLUMN IF NOT EXISTS "platform" TEXT;
ALTER TABLE "RefreshSession" ADD COLUMN IF NOT EXISTS "osVersion" TEXT;
ALTER TABLE "RefreshSession" ADD COLUMN IF NOT EXISTS "appVersion" TEXT;
ALTER TABLE "RefreshSession" ADD COLUMN IF NOT EXISTS "ipAddress" TEXT;
ALTER TABLE "RefreshSession" ADD COLUMN IF NOT EXISTS "locationLabel" TEXT;
ALTER TABLE "RefreshSession" ADD COLUMN IF NOT EXISTS "lastActiveAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

CREATE INDEX IF NOT EXISTS "RefreshSession_userId_revokedAt_lastActiveAt_idx"
  ON "RefreshSession" ("userId", "revokedAt", "lastActiveAt");
