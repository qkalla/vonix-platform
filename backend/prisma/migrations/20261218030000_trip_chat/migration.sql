CREATE TABLE "TripChatMessage" (
  "id" TEXT NOT NULL,
  "orderId" TEXT NOT NULL,
  "senderId" TEXT NOT NULL,
  "senderRole" TEXT NOT NULL,
  "body" TEXT NOT NULL,
  "readAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "TripChatMessage_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "TripChatMessage_orderId_createdAt_idx" ON "TripChatMessage"("orderId", "createdAt");
CREATE INDEX "TripChatMessage_senderId_idx" ON "TripChatMessage"("senderId");
ALTER TABLE "TripChatMessage" ADD CONSTRAINT "TripChatMessage_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE;
