CREATE TABLE "AnnouncementClickHit" (
    "id" TEXT NOT NULL,
    "announcementId" TEXT NOT NULL,
    "userId" TEXT,
    "deviceId" TEXT,
    "clickedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AnnouncementClickHit_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "AnnouncementClickHit_announcementId_userId_clickedAt_idx"
ON "AnnouncementClickHit"("announcementId", "userId", "clickedAt");

CREATE INDEX "AnnouncementClickHit_announcementId_deviceId_clickedAt_idx"
ON "AnnouncementClickHit"("announcementId", "deviceId", "clickedAt");

ALTER TABLE "AnnouncementClickHit"
ADD CONSTRAINT "AnnouncementClickHit_announcementId_fkey"
FOREIGN KEY ("announcementId") REFERENCES "Announcement"("id")
ON DELETE CASCADE ON UPDATE CASCADE;
