DROP INDEX "Review_orderId_authorId_key";

CREATE UNIQUE INDEX "Review_orderId_authorId_subjectId_key"
ON "Review"("orderId", "authorId", "subjectId");
