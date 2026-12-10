-- Ordered promo-card slots (1..3) for the Food Header and Market Header rails.
-- Additive only: nullable, so every existing announcement row is untouched.
ALTER TABLE "Announcement" ADD COLUMN "slot" INTEGER;

-- One active card per slot, per placement. Partial unique index so draft or
-- cleared rows (isActive = false) never collide.
CREATE UNIQUE INDEX "Announcement_placement_slot_active_key"
ON "Announcement"("placement", "slot")
WHERE "slot" IS NOT NULL AND "isActive" = true;

CREATE INDEX "Announcement_placement_slot_isActive_idx"
ON "Announcement"("placement", "slot", "isActive");
