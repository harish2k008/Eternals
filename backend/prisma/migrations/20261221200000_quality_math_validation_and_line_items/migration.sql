-- AlterTable
ALTER TABLE "Document" ADD COLUMN "humanReviewRequired" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "imageQualityIssues" JSONB,
ADD COLUMN "imageQualityNeedsReview" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "imageQualityScore" DOUBLE PRECISION,
ADD COLUMN "imageQualityStatus" TEXT;

-- Backfill humanReviewRequired accurately for existing records without modifying user data
UPDATE "Document"
SET "humanReviewRequired" = true
WHERE "status" = 'requires_review'
   OR "workflowState" IN ('PENDING_REVIEW', 'VERIFICATION_FAILED')
   OR EXISTS (
     SELECT 1 FROM "ReviewRecord" r WHERE r."documentId" = "Document"."id"
   );

-- AlterTable
ALTER TABLE "ExtractionResult" ADD COLUMN "lineItems" JSONB NOT NULL DEFAULT '[]',
ADD COLUMN "mathValidation" JSONB;
