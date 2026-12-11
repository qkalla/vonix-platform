-- P2022 hotfix: CampaignBanner.updatedById declared in schema.prisma but never migrated.
ALTER TABLE "CampaignBanner" ADD COLUMN IF NOT EXISTS "updatedById" TEXT;
