ALTER TYPE "Role" ADD VALUE IF NOT EXISTS 'MARKETING_PROMO_MANAGER';
ALTER TYPE "Role" ADD VALUE IF NOT EXISTS 'KYC_ONBOARDING_OFFICER';
ALTER TYPE "Role" ADD VALUE IF NOT EXISTS 'OPERATIONS_DISPATCHER';

ALTER TABLE "User"
  ADD COLUMN "opsRegistrationDetailsEncrypted" TEXT;

ALTER TABLE "MerchantProfile"
  ADD COLUMN "isPinned" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "pinRank" INTEGER,
  ADD COLUMN "pinnedUntil" TIMESTAMP(3),
  ADD COLUMN "priorityScore" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "pinnedById" TEXT,
  ADD COLUMN "pinnedAt" TIMESTAMP(3),
  ADD COLUMN "priorityUpdatedById" TEXT,
  ADD COLUMN "priorityUpdatedAt" TIMESTAMP(3);

CREATE INDEX "MerchantProfile_category_isVerified_acceptsOrders_isPinned_pinRank_priorityScore_idx"
  ON "MerchantProfile"("category", "isVerified", "acceptsOrders", "isPinned", "pinRank", "priorityScore");

ALTER TABLE "Announcement"
  ADD COLUMN "service" TEXT,
  ADD COLUMN "badgeText" TEXT,
  ADD COLUMN "promoCode" TEXT,
  ADD COLUMN "accentColor" TEXT,
  ADD COLUMN "updatedById" TEXT;

CREATE INDEX "Announcement_placement_service_isActive_startsAt_idx"
  ON "Announcement"("placement", "service", "isActive", "startsAt");

ALTER TABLE "PartnerDocument"
  ADD COLUMN "originalName" TEXT,
  ADD COLUMN "contentType" TEXT,
  ADD COLUMN "sizeBytes" INTEGER,
  ADD COLUMN "reviewedAt" TIMESTAMP(3);

ALTER TABLE "FleetPartner"
  ADD COLUMN "taxRegistrationNumber" TEXT,
  ADD COLUMN "verificationStatus" "VerificationStatus" NOT NULL DEFAULT 'UNVERIFIED',
  ADD COLUMN "isVerified" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "verificationReason" TEXT;
