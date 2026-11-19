CREATE TABLE "ClientProfile" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "basketState" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ClientProfile_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "SavedAddress" (
    "id" TEXT NOT NULL,
    "clientProfileId" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "latitude" DECIMAL(10,7) NOT NULL,
    "longitude" DECIMAL(10,7) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SavedAddress_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ClientProfile_userId_key"
ON "ClientProfile"("userId");

CREATE UNIQUE INDEX "SavedAddress_clientProfileId_label_key"
ON "SavedAddress"("clientProfileId", "label");

CREATE INDEX "SavedAddress_clientProfileId_createdAt_idx"
ON "SavedAddress"("clientProfileId", "createdAt");

ALTER TABLE "ClientProfile"
ADD CONSTRAINT "ClientProfile_userId_fkey"
FOREIGN KEY ("userId") REFERENCES "User"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "SavedAddress"
ADD CONSTRAINT "SavedAddress_clientProfileId_fkey"
FOREIGN KEY ("clientProfileId") REFERENCES "ClientProfile"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

INSERT INTO "ClientProfile" ("id", "userId", "updatedAt")
SELECT "id", "id", CURRENT_TIMESTAMP
FROM "User"
WHERE "roles" @> ARRAY['CLIENT']::"Role"[];
