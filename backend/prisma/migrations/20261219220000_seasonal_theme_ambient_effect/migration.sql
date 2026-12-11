-- Seasonal theme engine: ambient effect + accent/badge colors + custom assets.
--
-- Adds the columns the VONIX OPS "Seasonal theme engine" panel writes and the
-- public GET /v1/app/theme feed reads. Fully idempotent: nullable or defaulted
-- scalars, so repeated `prisma migrate deploy` runs are safe with zero data loss.
ALTER TABLE "AppRemoteConfig" ADD COLUMN IF NOT EXISTS "ambientEffect" TEXT NOT NULL DEFAULT 'NONE';
ALTER TABLE "AppRemoteConfig" ADD COLUMN IF NOT EXISTS "themeAccentColor" TEXT;
ALTER TABLE "AppRemoteConfig" ADD COLUMN IF NOT EXISTS "themeBadgeColor" TEXT;
ALTER TABLE "AppRemoteConfig" ADD COLUMN IF NOT EXISTS "themeAssets" JSONB;
