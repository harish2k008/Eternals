-- Add 3-tier sensitivity and verification decision metadata on Document (non-destructive)
ALTER TABLE "Document"
  ADD COLUMN IF NOT EXISTS "sensitivityLevel" TEXT NOT NULL DEFAULT 'low',
  ADD COLUMN IF NOT EXISTS "verificationDecision" TEXT,
  ADD COLUMN IF NOT EXISTS "verificationReason" TEXT;

-- Create dedicated ReviewCase table enforcing at most ONE active Human Verification case per document
CREATE TABLE IF NOT EXISTS "ReviewCase" (
  "id" TEXT NOT NULL,
  "documentId" TEXT NOT NULL,
  "activeDocumentId" TEXT,
  "userId" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'open',
  "sensitivityLevel" TEXT NOT NULL DEFAULT 'medium',
  "reason" TEXT NOT NULL,
  "reviewerId" TEXT,
  "reviewedAt" TIMESTAMP(3),
  "comments" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "ReviewCase_pkey" PRIMARY KEY ("id")
);

-- Unique constraint guarantees at most one open/active review case per document at the database level
CREATE UNIQUE INDEX IF NOT EXISTS "ReviewCase_activeDocumentId_key" ON "ReviewCase"("activeDocumentId");
CREATE INDEX IF NOT EXISTS "ReviewCase_userId_status_updatedAt_idx" ON "ReviewCase"("userId", "status", "updatedAt");
CREATE INDEX IF NOT EXISTS "ReviewCase_documentId_createdAt_idx" ON "ReviewCase"("documentId", "createdAt");

ALTER TABLE "ReviewCase"
  ADD CONSTRAINT "ReviewCase_documentId_fkey"
  FOREIGN KEY ("documentId") REFERENCES "Document"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "ReviewCase"
  ADD CONSTRAINT "ReviewCase_reviewerId_fkey"
  FOREIGN KEY ("reviewerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Backfill sensitivityLevel & verificationDecision for existing documents without modifying relationships or deleting data
UPDATE "Document"
SET
  "sensitivityLevel" = CASE
    WHEN "documentType" IN ('Identity Document', 'Bank Statement') THEN 'high'
    WHEN "documentType" IN ('Invoice', 'Contract', 'Purchase Order', 'Form', 'Report') THEN 'medium'
    ELSE 'low'
  END,
  "verificationDecision" = CASE
    WHEN "workflowState" = 'APPROVED' AND "humanReviewRequired" = false THEN 'auto_verified'
    WHEN "workflowState" = 'APPROVED' AND "humanReviewRequired" = true THEN 'accepted'
    WHEN "workflowState" = 'REJECTED' THEN 'rejected'
    WHEN "status" = 'failed' THEN 'failed'
    WHEN "status" = 'requires_review' OR "workflowState" IN ('PENDING_REVIEW', 'VERIFICATION_FAILED') THEN 'human_review_required'
    ELSE NULL
  END,
  "verificationReason" = CASE
    WHEN "workflowState" = 'APPROVED' AND "humanReviewRequired" = false THEN 'All checks passed automatically.'
    WHEN "workflowState" = 'APPROVED' AND "humanReviewRequired" = true THEN 'Accepted by reviewer.'
    WHEN "workflowState" = 'REJECTED' THEN 'Rejected by reviewer.'
    WHEN "status" = 'requires_review' OR "workflowState" IN ('PENDING_REVIEW', 'VERIFICATION_FAILED') THEN 'Requires human verification.'
    ELSE NULL
  END
WHERE "verificationDecision" IS NULL;

-- Backfill at most ONE active ReviewCase per existing document awaiting human review
INSERT INTO "ReviewCase" (
  "id",
  "documentId",
  "activeDocumentId",
  "userId",
  "status",
  "sensitivityLevel",
  "reason",
  "createdAt",
  "updatedAt"
)
SELECT
  gen_random_uuid()::text,
  d."id",
  d."id",
  d."userId",
  'open',
  d."sensitivityLevel",
  COALESCE(d."verificationReason", 'Requires human verification.'),
  d."createdAt",
  d."updatedAt"
FROM "Document" d
WHERE d."status" = 'requires_review'
   OR d."workflowState" IN ('PENDING_REVIEW', 'VERIFICATION_FAILED')
ON CONFLICT ("activeDocumentId") DO NOTHING;
