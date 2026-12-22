-- AlterTable
ALTER TABLE "Document" ADD COLUMN "imageSha256" TEXT;

-- Backfill imageSha256 for existing image records where unique per (userId, checksum)
-- without deleting or modifying any existing rows or relationships.
WITH ranked_images AS (
  SELECT "id", "checksum",
         ROW_NUMBER() OVER (PARTITION BY "userId", "checksum" ORDER BY "createdAt" ASC, "id" ASC) AS rn
  FROM "Document"
  WHERE "mimeType" LIKE 'image/%'
)
UPDATE "Document" d
SET "imageSha256" = r."checksum"
FROM ranked_images r
WHERE d."id" = r."id" AND r.rn = 1;

-- CreateIndex
CREATE UNIQUE INDEX "Document_userId_imageSha256_key" ON "Document"("userId", "imageSha256");

-- AlterTable
ALTER TABLE "Activity" ADD COLUMN "dismissedAt" TIMESTAMP(3),
ADD COLUMN "readAt" TIMESTAMP(3);

-- CreateIndex
CREATE INDEX "Activity_userId_dismissedAt_createdAt_idx" ON "Activity"("userId", "dismissedAt", "createdAt");
