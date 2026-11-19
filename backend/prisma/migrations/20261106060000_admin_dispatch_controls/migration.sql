CREATE TYPE "SupportTicketStatus" AS ENUM (
  'OPEN',
  'IN_PROGRESS',
  'RESOLVED',
  'CLOSED'
);

CREATE TABLE "DispatchAdminAudit" (
  "id" TEXT NOT NULL,
  "adminUserId" TEXT NOT NULL,
  "action" TEXT NOT NULL,
  "targetType" TEXT NOT NULL,
  "targetId" TEXT NOT NULL,
  "details" JSONB NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "DispatchAdminAudit_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "DispatchAdminAudit_adminUserId_fkey"
    FOREIGN KEY ("adminUserId") REFERENCES "User"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE INDEX "DispatchAdminAudit_targetType_targetId_createdAt_idx"
ON "DispatchAdminAudit"("targetType", "targetId", "createdAt");

CREATE INDEX "DispatchAdminAudit_adminUserId_createdAt_idx"
ON "DispatchAdminAudit"("adminUserId", "createdAt");

CREATE TABLE "SupportTicket" (
  "id" TEXT NOT NULL,
  "customerId" TEXT NOT NULL,
  "orderId" TEXT,
  "subject" TEXT NOT NULL,
  "message" TEXT NOT NULL,
  "status" "SupportTicketStatus" NOT NULL DEFAULT 'OPEN',
  "resolution" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "SupportTicket_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "SupportTicket_customerId_fkey"
    FOREIGN KEY ("customerId") REFERENCES "User"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "SupportTicket_orderId_fkey"
    FOREIGN KEY ("orderId") REFERENCES "Order"("id")
    ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE INDEX "SupportTicket_status_createdAt_idx"
ON "SupportTicket"("status", "createdAt");

CREATE INDEX "SupportTicket_customerId_createdAt_idx"
ON "SupportTicket"("customerId", "createdAt");

CREATE INDEX "SupportTicket_orderId_idx"
ON "SupportTicket"("orderId");
