-- AlterTable
ALTER TABLE "Document" ADD COLUMN     "approvedAt" TIMESTAMP(3),
ADD COLUMN     "approvedBy" TEXT,
ADD COLUMN     "finalVerifiedAt" TIMESTAMP(3),
ADD COLUMN     "workflowState" TEXT NOT NULL DEFAULT 'PROCESSING';

-- AlterTable
ALTER TABLE "ExtractedField" ADD COLUMN     "correctionReason" TEXT,
ADD COLUMN     "originalValue" TEXT,
ADD COLUMN     "reviewDecision" TEXT,
ADD COLUMN     "reviewStatus" TEXT NOT NULL DEFAULT 'not_required',
ADD COLUMN     "reviewedAt" TIMESTAMP(3),
ADD COLUMN     "reviewedBy" TEXT,
ADD COLUMN     "reviewedByName" TEXT;

-- AlterTable
ALTER TABLE "ReviewRecord" ADD COLUMN     "fieldKey" TEXT,
ADD COLUMN     "newValue" TEXT,
ADD COLUMN     "previousValue" TEXT;

-- Backfill existing document workflowState safely without modifying user data
UPDATE "Document" SET "workflowState" = 'APPROVED', "finalVerifiedAt" = COALESCE("processingFinishedAt", "updatedAt")
  WHERE "status" = 'completed';
UPDATE "Document" SET "workflowState" = 'PENDING_REVIEW'
  WHERE "status" = 'requires_review';
UPDATE "Document" SET "workflowState" = 'VERIFICATION_FAILED'
  WHERE "status" = 'failed';

-- Backfill existing flagged extracted fields as pending review
UPDATE "ExtractedField" SET "reviewStatus" = 'pending', "originalValue" = "value"
  WHERE "status" IN ('warning', 'error', 'missing');
UPDATE "ExtractedField" SET "reviewStatus" = 'corrected', "reviewedByName" = "correctedBy", "reviewedAt" = "correctedAt"
  WHERE "correctedAt" IS NOT NULL;
