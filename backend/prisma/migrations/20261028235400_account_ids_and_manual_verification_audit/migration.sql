ALTER TABLE "User" ADD COLUMN "accountId" TEXT;

WITH numbered_users AS (
  SELECT "id", ROW_NUMBER() OVER (ORDER BY "createdAt", "id") AS account_number
  FROM "User"
)
UPDATE "User" AS users
SET "accountId" = 'VNX-' || LPAD(numbered_users.account_number::TEXT, 5, '0')
FROM numbered_users
WHERE users."id" = numbered_users."id";

ALTER TABLE "User" ALTER COLUMN "accountId" SET NOT NULL;
CREATE UNIQUE INDEX "User_accountId_key" ON "User"("accountId");

CREATE TABLE "VerificationAudit" (
  "id" TEXT NOT NULL,
  "subjectUserId" TEXT NOT NULL,
  "reviewerUserId" TEXT NOT NULL,
  "method" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "VerificationAudit_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "VerificationAudit_subjectUserId_createdAt_idx"
  ON "VerificationAudit"("subjectUserId", "createdAt");
CREATE INDEX "VerificationAudit_reviewerUserId_createdAt_idx"
  ON "VerificationAudit"("reviewerUserId", "createdAt");
ALTER TABLE "VerificationAudit"
  ADD CONSTRAINT "VerificationAudit_subjectUserId_fkey"
  FOREIGN KEY ("subjectUserId") REFERENCES "User"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "VerificationAudit"
  ADD CONSTRAINT "VerificationAudit_reviewerUserId_fkey"
  FOREIGN KEY ("reviewerUserId") REFERENCES "User"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
