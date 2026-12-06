-- Campaign placements, banner creative, frequency-cap ledger
ALTER TABLE "Announcement" ADD COLUMN "placement" TEXT;
ALTER TABLE "Announcement" ADD COLUMN "merchantId" TEXT;
ALTER TABLE "Announcement" ADD COLUMN "bannerImageUrl" TEXT;
ALTER TABLE "Announcement" ADD COLUMN "themeStyle" JSONB;
ALTER TABLE "Announcement" ADD COLUMN "attributedOrdersCount" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "Announcement" ALTER COLUMN "priority" SET DEFAULT 10;

CREATE TABLE "AnnouncementFrequencyHit" (
    "id" TEXT NOT NULL,
    "announcementId" TEXT NOT NULL,
    "userId" TEXT,
    "deviceId" TEXT,
    "shownAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "AnnouncementFrequencyHit_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "AnnouncementFrequencyHit_announcementId_userId_shownAt_idx" ON "AnnouncementFrequencyHit"("announcementId", "userId", "shownAt");
CREATE INDEX "AnnouncementFrequencyHit_announcementId_deviceId_shownAt_idx" ON "AnnouncementFrequencyHit"("announcementId", "deviceId", "shownAt");
ALTER TABLE "AnnouncementFrequencyHit" ADD CONSTRAINT "AnnouncementFrequencyHit_announcementId_fkey" FOREIGN KEY ("announcementId") REFERENCES "Announcement"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "Announcement" ADD CONSTRAINT "Announcement_merchantId_fkey" FOREIGN KEY ("merchantId") REFERENCES "MerchantProfile"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX "Announcement_placement_isActive_startsAt_idx" ON "Announcement"("placement", "isActive", "startsAt");
CREATE INDEX "Announcement_merchantId_idx" ON "Announcement"("merchantId");

-- Promo anti-abuse: per-user cap + immutable claim ledger
ALTER TABLE "PromoCode" ADD COLUMN "maxUsesPerUser" INTEGER;
CREATE TABLE "PromoClaimLedger" (
    "id" TEXT NOT NULL,
    "promoCodeId" TEXT NOT NULL,
    "userId" TEXT,
    "phoneHash" TEXT,
    "deviceHash" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PromoClaimLedger_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "PromoClaimLedger_promoCodeId_phoneHash_key" ON "PromoClaimLedger"("promoCodeId", "phoneHash");
CREATE UNIQUE INDEX "PromoClaimLedger_promoCodeId_deviceHash_key" ON "PromoClaimLedger"("promoCodeId", "deviceHash");
CREATE INDEX "PromoClaimLedger_promoCodeId_createdAt_idx" ON "PromoClaimLedger"("promoCodeId", "createdAt");
ALTER TABLE "PromoClaimLedger" ADD CONSTRAINT "PromoClaimLedger_promoCodeId_fkey" FOREIGN KEY ("promoCodeId") REFERENCES "PromoCode"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Support agent attribution + closed-chat lock metadata
ALTER TABLE "SupportTicket" ADD COLUMN "assignedStaffId" TEXT;
ALTER TABLE "SupportTicket" ADD COLUMN "assignedStaffCode" TEXT;
ALTER TABLE "SupportTicket" ADD COLUMN "assignedStaffName" TEXT;
ALTER TABLE "SupportTicket" ADD COLUMN "closedByStaffId" TEXT;
ALTER TABLE "SupportTicket" ADD COLUMN "closedByStaffName" TEXT;
ALTER TABLE "SupportTicket" ADD COLUMN "closedAt" TIMESTAMP(3);
