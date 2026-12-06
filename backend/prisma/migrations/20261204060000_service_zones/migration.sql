CREATE TABLE "ServiceZone" (
  "id" TEXT NOT NULL,
  "code" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "nameHy" TEXT,
  "nameRu" TEXT,
  "nameFr" TEXT,
  "marz" TEXT NOT NULL,
  "centerLat" DOUBLE PRECISION NOT NULL,
  "centerLng" DOUBLE PRECISION NOT NULL,
  "radiusKm" DOUBLE PRECISION NOT NULL DEFAULT 25,
  "minFareAmd" INTEGER NOT NULL DEFAULT 100,
  "perKmAmd" INTEGER NOT NULL DEFAULT 100,
  "surgeCap" DOUBLE PRECISION NOT NULL DEFAULT 1.25,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ServiceZone_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ServiceZone_code_key" ON "ServiceZone"("code");
CREATE INDEX "ServiceZone_isActive_marz_idx" ON "ServiceZone"("isActive", "marz");
