ALTER TYPE "OrderStatus" ADD VALUE 'READY_FOR_DELIVERY';

ALTER TABLE "Order"
ADD COLUMN "pickupVerificationPinHash" TEXT,
ADD COLUMN "pickupVerificationPinEncrypted" TEXT,
ADD COLUMN "pickupVerifiedAt" TIMESTAMP(3);
