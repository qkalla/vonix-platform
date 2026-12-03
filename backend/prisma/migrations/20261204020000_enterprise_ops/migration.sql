-- CreateEnum
DO $$ BEGIN
  ALTER TYPE "VonixCoinEntryType" ADD VALUE IF NOT EXISTS 'BONUS_GRANT';
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$ BEGIN
  ALTER TYPE "VonixCoinEntryType" ADD VALUE IF NOT EXISTS 'BONUS_DEDUCT';
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- CreateTable
CREATE TABLE IF NOT EXISTS "CelebrationCampaign" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "nameHy" TEXT,
    "nameRu" TEXT,
    "nameFr" TEXT,
    "greetingEn" TEXT,
    "greetingHy" TEXT,
    "greetingRu" TEXT,
    "greetingFr" TEXT,
    "startsAt" TIMESTAMP(3) NOT NULL,
    "endsAt" TIMESTAMP(3) NOT NULL,
    "recursAnnually" BOOLEAN NOT NULL DEFAULT false,
    "particleStyle" TEXT,
    "accentColor" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "priority" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "CelebrationCampaign_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "CelebrationCampaign_key_key" ON "CelebrationCampaign"("key");
CREATE INDEX IF NOT EXISTS "CelebrationCampaign_isActive_startsAt_endsAt_idx" ON "CelebrationCampaign"("isActive", "startsAt", "endsAt");

CREATE TABLE IF NOT EXISTS "Office" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "nameHy" TEXT,
    "nameRu" TEXT,
    "nameFr" TEXT,
    "city" TEXT,
    "district" TEXT,
    "address" TEXT,
    "workingHours" TEXT,
    "allowedCidrs" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "Office_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "StaffProfile" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "officeId" TEXT,
    "employeeCode" TEXT,
    "jobTitle" TEXT,
    "employmentStatus" TEXT NOT NULL DEFAULT 'ACTIVE',
    "totpSecret" TEXT,
    "totpEnabled" BOOLEAN NOT NULL DEFAULT false,
    "lastLoginAt" TIMESTAMP(3),
    "lastLoginIp" TEXT,
    "allowedCidrs" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "StaffProfile_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "StaffProfile_userId_key" UNIQUE ("userId"),
    CONSTRAINT "StaffProfile_employeeCode_key" UNIQUE ("employeeCode")
);
CREATE INDEX IF NOT EXISTS "StaffProfile_officeId_idx" ON "StaffProfile"("officeId");
CREATE INDEX IF NOT EXISTS "StaffProfile_employmentStatus_idx" ON "StaffProfile"("employmentStatus");
ALTER TABLE "StaffProfile" ADD CONSTRAINT "StaffProfile_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "StaffProfile" ADD CONSTRAINT "StaffProfile_officeId_fkey" FOREIGN KEY ("officeId") REFERENCES "Office"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE IF NOT EXISTS "Announcement" (
    "id" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "titleEn" TEXT NOT NULL,
    "titleHy" TEXT,
    "titleRu" TEXT,
    "titleFr" TEXT,
    "bodyEn" TEXT NOT NULL,
    "bodyHy" TEXT,
    "bodyRu" TEXT,
    "bodyFr" TEXT,
    "imageUrl" TEXT,
    "ctaLabel" TEXT,
    "ctaRoute" TEXT,
    "segment" TEXT NOT NULL DEFAULT 'ALL',
    "startsAt" TIMESTAMP(3) NOT NULL,
    "endsAt" TIMESTAMP(3),
    "frequencyCap" INTEGER NOT NULL DEFAULT 3,
    "priority" INTEGER NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "impressions" INTEGER NOT NULL DEFAULT 0,
    "clicks" INTEGER NOT NULL DEFAULT 0,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "Announcement_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "Announcement_type_isActive_startsAt_idx" ON "Announcement"("type", "isActive", "startsAt");

CREATE TABLE IF NOT EXISTS "LegalDocument" (
    "id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "locale" TEXT NOT NULL DEFAULT 'en',
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "requiresReconsent" BOOLEAN NOT NULL DEFAULT false,
    "publishedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "LegalDocument_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "LegalDocument_kind_version_locale_key" ON "LegalDocument"("kind", "version", "locale");
CREATE INDEX IF NOT EXISTS "LegalDocument_kind_locale_publishedAt_idx" ON "LegalDocument"("kind", "locale", "publishedAt");
