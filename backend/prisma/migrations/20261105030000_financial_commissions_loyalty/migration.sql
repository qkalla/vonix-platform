ALTER TYPE "OrderStatus"
  ADD VALUE IF NOT EXISTS 'PAYMENT_FAILED_PENDING_RETRY' BEFORE 'ACCEPTED';

CREATE TYPE "PaymentMethod" AS ENUM ('CASH', 'CARD', 'WALLET');
CREATE TYPE "VonixCoinEntryType" AS ENUM ('EARN', 'REDEEM', 'EXPIRE');

ALTER TABLE "Order"
  ADD COLUMN "paymentMethod" "PaymentMethod" NOT NULL DEFAULT 'CASH';

CREATE TABLE "OrderFinancials" (
  "id" TEXT NOT NULL,
  "orderId" TEXT NOT NULL,
  "paymentMethod" "PaymentMethod" NOT NULL,
  "grossFare" INTEGER NOT NULL,
  "stateDutyFee" INTEGER NOT NULL,
  "paymentGatewayFee" INTEGER NOT NULL,
  "platformCommission" INTEGER NOT NULL,
  "netCompanyProfit" INTEGER NOT NULL,
  "driverPayout" INTEGER NOT NULL,
  "merchantCommission" INTEGER NOT NULL,
  "merchantPayout" INTEGER NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "OrderFinancials_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "OrderFinancials_orderId_key"
  ON "OrderFinancials"("orderId");

ALTER TABLE "OrderFinancials"
  ADD CONSTRAINT "OrderFinancials_orderId_fkey"
  FOREIGN KEY ("orderId") REFERENCES "Order"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "VonixCoinWallet" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "balanceCoins" INTEGER NOT NULL DEFAULT 0,
  "lastActivityAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "VonixCoinWallet_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "VonixCoinWallet_userId_key"
  ON "VonixCoinWallet"("userId");

CREATE INDEX "VonixCoinWallet_lastActivityAt_idx"
  ON "VonixCoinWallet"("lastActivityAt");

ALTER TABLE "VonixCoinWallet"
  ADD CONSTRAINT "VonixCoinWallet_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "VonixCoinEntry" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "orderId" TEXT,
  "type" "VonixCoinEntryType" NOT NULL,
  "amount" INTEGER NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "VonixCoinEntry_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "VonixCoinEntry_orderId_type_key"
  ON "VonixCoinEntry"("orderId", "type");

CREATE INDEX "VonixCoinEntry_userId_createdAt_idx"
  ON "VonixCoinEntry"("userId", "createdAt");

ALTER TABLE "VonixCoinEntry"
  ADD CONSTRAINT "VonixCoinEntry_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id")
  ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "VonixCoinEntry_orderId_fkey"
  FOREIGN KEY ("orderId") REFERENCES "Order"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;
