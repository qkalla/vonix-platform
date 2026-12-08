ALTER TABLE "Announcement"
  ADD COLUMN "targetZoneId" TEXT;

CREATE INDEX "Announcement_targetZoneId_idx"
  ON "Announcement"("targetZoneId");

ALTER TABLE "Announcement"
  ADD CONSTRAINT "Announcement_targetZoneId_fkey"
  FOREIGN KEY ("targetZoneId") REFERENCES "DeliveryZone"("id")
  ON DELETE SET NULL
  ON UPDATE CASCADE;
