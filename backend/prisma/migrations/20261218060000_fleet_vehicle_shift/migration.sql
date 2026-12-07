-- Fleet vehicles, driver shifts, delivery tracking links, merchant API keys,
-- and order recipient / proof-of-delivery / fleet-vehicle fields.

CREATE TABLE "FleetVehicle" (
    "id" TEXT NOT NULL,
    "fleetPartnerId" TEXT,
    "soloDriverId" TEXT,
    "serviceType" "VehicleType" NOT NULL,
    "vehicleClass" TEXT,
    "makeModel" TEXT NOT NULL,
    "color" TEXT,
    "plateNumber" TEXT,
    "insuranceExpiresAt" TIMESTAMP(3),
    "inspectionExpiresAt" TIMESTAMP(3),
    "verificationStatus" "VerificationStatus" NOT NULL DEFAULT 'PENDING_REVIEW',
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "FleetVehicle_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "DriverVehicleShift" (
    "id" TEXT NOT NULL,
    "driverProfileId" TEXT NOT NULL,
    "vehicleId" TEXT NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "endedAt" TIMESTAMP(3),
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    CONSTRAINT "DriverVehicleShift_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "DeliveryTrackingLink" (
    "id" TEXT NOT NULL,
    "token" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "DeliveryTrackingLink_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "MerchantApiKey" (
    "id" TEXT NOT NULL,
    "merchantId" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "keyPrefix" TEXT NOT NULL,
    "keyHash" TEXT NOT NULL,
    "hmacSecret" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "lastUsedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "MerchantApiKey_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "Order" ADD COLUMN "recipientUserId" TEXT,
    ADD COLUMN "recipientPhone" TEXT,
    ADD COLUMN "recipientName" TEXT,
    ADD COLUMN "codAmountAmd" INTEGER,
    ADD COLUMN "pickupProofKey" TEXT,
    ADD COLUMN "dropoffProofKey" TEXT,
    ADD COLUMN "podAt" TIMESTAMP(3),
    ADD COLUMN "fleetVehicleId" TEXT;

ALTER TABLE "DriverProfile" ADD COLUMN "activeFleetVehicleId" TEXT;
ALTER TABLE "DriverFleetAssignment" ADD COLUMN "driverSharePercent" INTEGER;

CREATE UNIQUE INDEX "DeliveryTrackingLink_token_key" ON "DeliveryTrackingLink"("token");
CREATE UNIQUE INDEX "MerchantApiKey_keyHash_key" ON "MerchantApiKey"("keyHash");
CREATE INDEX "FleetVehicle_fleetPartnerId_idx" ON "FleetVehicle"("fleetPartnerId");
CREATE INDEX "FleetVehicle_soloDriverId_idx" ON "FleetVehicle"("soloDriverId");
CREATE INDEX "DriverVehicleShift_driverProfileId_status_idx" ON "DriverVehicleShift"("driverProfileId", "status");
CREATE INDEX "DriverVehicleShift_vehicleId_status_idx" ON "DriverVehicleShift"("vehicleId", "status");
CREATE INDEX "DeliveryTrackingLink_orderId_idx" ON "DeliveryTrackingLink"("orderId");
CREATE INDEX "MerchantApiKey_merchantId_idx" ON "MerchantApiKey"("merchantId");

ALTER TABLE "FleetVehicle" ADD CONSTRAINT "FleetVehicle_fleetPartnerId_fkey"
    FOREIGN KEY ("fleetPartnerId") REFERENCES "FleetPartner"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "FleetVehicle" ADD CONSTRAINT "FleetVehicle_soloDriverId_fkey"
    FOREIGN KEY ("soloDriverId") REFERENCES "DriverProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "DriverVehicleShift" ADD CONSTRAINT "DriverVehicleShift_driverProfileId_fkey"
    FOREIGN KEY ("driverProfileId") REFERENCES "DriverProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "DriverVehicleShift" ADD CONSTRAINT "DriverVehicleShift_vehicleId_fkey"
    FOREIGN KEY ("vehicleId") REFERENCES "FleetVehicle"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "DeliveryTrackingLink" ADD CONSTRAINT "DeliveryTrackingLink_orderId_fkey"
    FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "MerchantApiKey" ADD CONSTRAINT "MerchantApiKey_merchantId_fkey"
    FOREIGN KEY ("merchantId") REFERENCES "MerchantProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Order" ADD CONSTRAINT "Order_recipientUserId_fkey"
    FOREIGN KEY ("recipientUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Order" ADD CONSTRAINT "Order_fleetVehicleId_fkey"
    FOREIGN KEY ("fleetVehicleId") REFERENCES "FleetVehicle"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "DriverProfile" ADD CONSTRAINT "DriverProfile_activeFleetVehicleId_fkey"
    FOREIGN KEY ("activeFleetVehicleId") REFERENCES "FleetVehicle"("id") ON DELETE SET NULL ON UPDATE CASCADE;
