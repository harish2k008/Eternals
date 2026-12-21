-- AlterTable
ALTER TABLE "Document" ADD COLUMN     "classificationConfidence" DOUBLE PRECISION,
ADD COLUMN     "classificationMeta" JSONB,
ADD COLUMN     "classificationNeedsReview" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "classificationReason" TEXT,
ADD COLUMN     "classificationSource" TEXT;

-- AlterTable
ALTER TABLE "ExtractionResult" ADD COLUMN     "rawOutput" JSONB;
