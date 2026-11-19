CREATE TABLE "WelcomePromotionIdentityClaim" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "phoneHash" TEXT NOT NULL,
    "installHash" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WelcomePromotionIdentityClaim_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "WelcomePromotionIdentityClaim_userId_key"
    ON "WelcomePromotionIdentityClaim"("userId");
CREATE UNIQUE INDEX "WelcomePromotionIdentityClaim_phoneHash_key"
    ON "WelcomePromotionIdentityClaim"("phoneHash");
CREATE UNIQUE INDEX "WelcomePromotionIdentityClaim_installHash_key"
    ON "WelcomePromotionIdentityClaim"("installHash");

ALTER TABLE "WelcomePromotionIdentityClaim"
    ADD CONSTRAINT "WelcomePromotionIdentityClaim_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "User"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
