-- AlterTable
ALTER TABLE "Order" ADD COLUMN "routeCoordinates" JSONB,
ADD COLUMN "trafficSegments" JSONB;

-- CreateTable
CREATE TABLE "Fleet" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "legalEntityType" TEXT,
    "tin" TEXT,
    "iban" TEXT,
    "idramPhone" TEXT,
    "ownerUserId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Fleet_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FleetPayout" (
    "id" TEXT NOT NULL,
    "fleetId" TEXT NOT NULL,
    "amountAmd" INTEGER NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'AMD',
    "destination" TEXT,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "processedAt" TIMESTAMP(3),

    CONSTRAINT "FleetPayout_pkey" PRIMARY KEY ("id")
);

-- AlterTable
ALTER TABLE "DriverProfile" ADD COLUMN "fleetId" TEXT;

-- CreateIndex
CREATE INDEX "Fleet_ownerUserId_idx" ON "Fleet"("ownerUserId");

-- CreateIndex
CREATE INDEX "FleetPayout_fleetId_status_idx" ON "FleetPayout"("fleetId", "status");

-- AddForeignKey
ALTER TABLE "Fleet" ADD CONSTRAINT "Fleet_ownerUserId_fkey" FOREIGN KEY ("ownerUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FleetPayout" ADD CONSTRAINT "FleetPayout_fleetId_fkey" FOREIGN KEY ("fleetId") REFERENCES "Fleet"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DriverProfile" ADD CONSTRAINT "DriverProfile_fleetId_fkey" FOREIGN KEY ("fleetId") REFERENCES "Fleet"("id") ON DELETE SET NULL ON UPDATE CASCADE;
