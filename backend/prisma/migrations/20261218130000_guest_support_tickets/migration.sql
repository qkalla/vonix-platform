ALTER TABLE "SupportTicket" ALTER COLUMN "customerId" DROP NOT NULL;
ALTER TABLE "SupportTicket" ADD COLUMN "guestName" TEXT;
ALTER TABLE "SupportTicket" ADD COLUMN "guestEmail" TEXT;
ALTER TABLE "SupportTicket" ADD COLUMN "guestPhone" TEXT;
ALTER TABLE "SupportTicket" ADD COLUMN "guestToken" TEXT;
CREATE UNIQUE INDEX "SupportTicket_guestToken_key" ON "SupportTicket"("guestToken");
