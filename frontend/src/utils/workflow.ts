import type { DocumentItem, ProcessingJobSummary } from '../types';

export type SimpleStageStatus = 'completed' | 'current' | 'upcoming' | 'skipped' | 'warning' | 'failed';

export interface SimplePipelineStage {
  id: 'received' | 'extracted' | 'validated' | 'human_verification' | 'final_verification';
  order: number;
  label: string;
  description: string;
  status: SimpleStageStatus;
  statusLabel: string;
}

export type NextActionKind = 'wait' | 'progress' | 'human_review' | 'final_verification' | 'retry' | 'view_document';

export interface DocumentNextStep {
  statusLabel: string;
  tone: 'info' | 'warning' | 'success' | 'danger';
  headline: string;
  description: string;
  reason?: string;
  primaryAction: {
    label: string;
    kind: NextActionKind;
    to?: string;
  };
  canExport: boolean;
  canRetry: boolean;
  needsHumanReview: boolean;
  isReadyForFinal: boolean;
}

/**
 * Derive a clean, human-friendly summary of why a document needs attention.
 * Never exposes internal model names, engine details, or raw logs.
 */
function buildReviewReason(doc: DocumentItem): string {
  const reasons: string[] = [];
  if (doc.imageQualityNeedsReview) {
    reasons.push('image quality is insufficient for reliable extraction');
  }
  if (doc.classificationNeedsReview) {
    reasons.push('document category needs confirmation');
  }
  if (doc.verification === 'mismatch') {
    reasons.push('one or more values failed validation or calculation checks');
  } else if (doc.verification === 'flagged') {
    reasons.push('some extracted values have lower extraction reliability');
  }
  if (doc.workflowState === 'VERIFICATION_FAILED') {
    reasons.push('required information is missing or invalid');
  }
  if (reasons.length === 0) {
    return 'Some extracted information needs your confirmation before final verification.';
  }
  const sentence = reasons.join('; ');
  return `${sentence.charAt(0).toUpperCase()}${sentence.slice(1)}.`;
}

/**
 * Compute the independent next-step guidance for a single document directly
 * from its persisted backend status and processing job state.
 */
export function deriveDocumentNextStep(
  doc: DocumentItem,
  job?: ProcessingJobSummary | null,
): DocumentNextStep {
  const workflowState = doc.workflowState;
  const isJobQueued = job?.status === 'queued' || doc.rawStatus === 'uploaded' || doc.rawStatus === 'queued';
  const isJobProcessing = job?.status === 'processing' || (doc.status === 'processing' && !isJobQueued);

  // 1. Uploaded / queued
  if (doc.status === 'processing' && isJobQueued) {
    return {
      statusLabel: 'Waiting to start',
      tone: 'info',
      headline: 'Document received — waiting for information extraction',
      description: 'Your document is in queue. Information extraction will begin automatically.',
      primaryAction: {
        label: 'View Progress',
        kind: 'progress',
        to: `/pipeline?doc=${doc.id}`,
      },
      canExport: false,
      canRetry: false,
      needsHumanReview: false,
      isReadyForFinal: false,
    };
  }

  // 2. Actively extracting / validating
  if (doc.status === 'processing' || isJobProcessing) {
    return {
      statusLabel: 'In Progress',
      tone: 'info',
      headline: 'Information extraction is in progress',
      description: 'We are reading and validating this document. Check back shortly for results.',
      primaryAction: {
        label: 'View Progress',
        kind: 'progress',
        to: `/pipeline?doc=${doc.id}`,
      },
      canExport: false,
      canRetry: false,
      needsHumanReview: false,
      isReadyForFinal: false,
    };
  }

  // 3. Rejected by reviewer
  if (workflowState === 'REJECTED') {
    return {
      statusLabel: 'Rejected',
      tone: 'danger',
      headline: 'Document was rejected during review',
      description: 'This document did not pass verification and was excluded from approved records.',
      primaryAction: {
        label: 'View Rejection Status',
        kind: 'view_document',
        to: `/documents?doc=${doc.id}`,
      },
      canExport: false,
      canRetry: false,
      needsHumanReview: false,
      isReadyForFinal: false,
    };
  }

  // 4. Processing failed
  if (doc.status === 'failed' || job?.status === 'failed') {
    const canRetry = job?.status === 'failed' || doc.rawStatus === 'failed';
    return {
      statusLabel: 'Failed · Action Required',
      tone: 'danger',
      headline: 'We could not finish extracting this document',
      description: doc.errorMessage
        ? 'An issue occurred while reading this file. Review the message below and retry if supported.'
        : 'An unexpected issue prevented verification from completing. You can retry the document.',
      primaryAction: canRetry
        ? { label: 'View Error', kind: 'retry' }
        : { label: 'View Error', kind: 'view_document', to: `/documents?doc=${doc.id}` },
      canExport: false,
      canRetry,
      needsHumanReview: false,
      isReadyForFinal: false,
    };
  }

  // 5. Verification failed after review (missing/invalid required fields)
  if (workflowState === 'VERIFICATION_FAILED') {
    return {
      statusLabel: 'Needs Correction',
      tone: 'warning',
      headline: 'Required corrections remain before final verification',
      description: buildReviewReason(doc),
      reason: buildReviewReason(doc),
      primaryAction: {
        label: 'Complete Human Verification',
        kind: 'human_review',
        to: `/review?doc=${doc.id}`,
      },
      canExport: false,
      canRetry: false,
      needsHumanReview: true,
      isReadyForFinal: false,
    };
  }

  // 6. Pending Human Verification
  if (
    workflowState === 'PENDING_REVIEW' ||
    doc.status === 'pending_review' ||
    doc.classificationNeedsReview ||
    doc.imageQualityNeedsReview
  ) {
    const reason = buildReviewReason(doc);
    return {
      statusLabel: 'Needs Human Verification',
      tone: 'warning',
      headline: 'Human Verification is required for flagged items',
      description: reason,
      reason,
      primaryAction: {
        label: 'Go to Human Verification',
        kind: 'human_review',
        to: `/review?doc=${doc.id}`,
      },
      canExport: false,
      canRetry: false,
      needsHumanReview: true,
      isReadyForFinal: false,
    };
  }

  // 7. Approved / Verified (either automatically or after Human Verification)
  if (workflowState === 'APPROVED' || doc.status === 'verified') {
    return {
      statusLabel: 'Verified · Ready to Export',
      tone: 'success',
      headline: doc.humanReviewRequired
        ? 'Human verification complete — ready for Final Verification'
        : 'All checks passed — ready for Final Verification',
      description:
        'View the verified structured information or download your data as CSV or Excel.',
      primaryAction: {
        label: 'View Final Results',
        kind: 'final_verification',
        to: `/extraction?doc=${doc.id}`,
      },
      canExport: true,
      canRetry: false,
      needsHumanReview: false,
      isReadyForFinal: true,
    };
  }

  return {
    statusLabel: 'In Progress',
    tone: 'info',
    headline: 'Document is being prepared',
    description: 'Check back in a moment to view extracted information.',
    primaryAction: {
      label: 'View Document Progress',
      kind: 'progress',
      to: `/pipeline?doc=${doc.id}`,
    },
    canExport: false,
    canRetry: false,
    needsHumanReview: false,
    isReadyForFinal: false,
  };
}

/**
 * Map internal 11-stage backend execution into the 5 clean, user-friendly
 * document progress stages required on the Pipeline page.
 */
export function deriveSimplePipelineStages(
  doc: DocumentItem,
  job?: ProcessingJobSummary | null,
): SimplePipelineStage[] {
  const workflowState = doc.workflowState;
  const stageMap = new Map((job?.stages ?? []).map((s) => [s.id, s]));

  const isDone = (ids: string[]) => ids.some((id) => {
    const s = stageMap.get(id)?.status;
    return s === 'completed' || s === 'warning';
  });
  const isActive = (ids: string[]) => ids.some((id) => stageMap.get(id)?.status === 'active');
  const isFailed = (ids: string[]) => ids.some((id) => stageMap.get(id)?.status === 'failed');

  const isDocVerified = workflowState === 'APPROVED' || doc.status === 'verified';
  const isDocFailed = doc.status === 'failed' || job?.status === 'failed';
  const isDocRejected = workflowState === 'REJECTED';
  const needsReview =
    workflowState === 'PENDING_REVIEW' ||
    workflowState === 'VERIFICATION_FAILED' ||
    doc.status === 'pending_review' ||
    Boolean(doc.classificationNeedsReview) ||
    Boolean(doc.imageQualityNeedsReview);

  // Stage 1: Document Received
  const received: SimplePipelineStage = {
    id: 'received',
    order: 1,
    label: 'Document Received',
    description: 'File uploaded and checked for integrity.',
    status: 'completed',
    statusLabel: 'Completed',
  };

  // Stage 2: Information Extracted
  let extractedStatus: SimpleStageStatus = 'upcoming';
  if (isDocVerified || needsReview || isDocRejected || isDone(['extraction'])) {
    extractedStatus = 'completed';
  } else if (isFailed(['ingestion', 'preflight', 'classification', 'ocr', 'extraction'])) {
    extractedStatus = 'failed';
  } else if (isActive(['ingestion', 'preflight', 'classification', 'ocr', 'extraction']) || doc.status === 'processing') {
    extractedStatus = 'current';
  }
  const extracted: SimplePipelineStage = {
    id: 'extracted',
    order: 2,
    label: 'Information Extracted',
    description: 'Key details read from the document.',
    status: extractedStatus,
    statusLabel:
      extractedStatus === 'completed'
        ? 'Completed'
        : extractedStatus === 'current'
          ? 'In Progress'
          : extractedStatus === 'failed'
            ? 'Failed'
            : 'Upcoming',
  };

  // Stage 3: Data Validated
  let validatedStatus: SimpleStageStatus = 'upcoming';
  if (isDocVerified || isDone(['pii', 'comparison', 'retry'])) {
    validatedStatus = needsReview && !isDocVerified ? 'warning' : 'completed';
  } else if (needsReview || isDocRejected) {
    validatedStatus = 'warning';
  } else if (isFailed(['deduplication', 'pii', 'comparison', 'retry', 'review', 'verification'])) {
    validatedStatus = 'failed';
  } else if (isActive(['deduplication', 'pii', 'comparison', 'retry'])) {
    validatedStatus = 'current';
  }
  const validated: SimplePipelineStage = {
    id: 'validated',
    order: 3,
    label: 'Data Validated',
    description: 'Required fields, formats, and calculations checked.',
    status: validatedStatus,
    statusLabel:
      validatedStatus === 'completed'
        ? 'Completed'
        : validatedStatus === 'warning'
          ? 'Exceptions Found'
          : validatedStatus === 'current'
            ? 'In Progress'
            : validatedStatus === 'failed'
              ? 'Failed'
              : 'Upcoming',
  };

  // Stage 4: Human Verification (Skipped / Not Required when not needed)
  let reviewStatus: SimpleStageStatus = 'upcoming';
  let reviewLabel = 'Upcoming';
  let reviewDesc = 'Manual review if any details need confirmation.';
  if (isDocVerified && !doc.humanReviewRequired) {
    reviewStatus = 'skipped';
    reviewLabel = 'Not Required';
    reviewDesc = 'All checks passed automatically — no manual review needed.';
  } else if (isDocVerified && doc.humanReviewRequired) {
    reviewStatus = 'completed';
    reviewLabel = 'Completed';
    reviewDesc = 'Flagged items were reviewed and confirmed.';
  } else if (isDocRejected) {
    reviewStatus = 'failed';
    reviewLabel = 'Rejected';
    reviewDesc = 'Rejected by reviewer.';
  } else if (needsReview) {
    reviewStatus = 'current';
    reviewLabel = 'Action Required';
    reviewDesc = buildReviewReason(doc);
  } else if (isDocFailed) {
    reviewStatus = 'skipped';
    reviewLabel = 'Skipped';
    reviewDesc = 'Stopped before review due to an extraction error.';
  }
  const humanVerification: SimplePipelineStage = {
    id: 'human_verification',
    order: 4,
    label: 'Human Verification',
    description: reviewDesc,
    status: reviewStatus,
    statusLabel: reviewLabel,
  };

  // Stage 5: Final Verification
  let finalStatus: SimpleStageStatus = 'upcoming';
  let finalLabel = 'Upcoming';
  let finalDesc = 'Structured verified information ready for viewing and export.';
  if (isDocVerified) {
    finalStatus = 'completed';
    finalLabel = 'Verified';
    finalDesc = 'Verified and ready to download as CSV or Excel.';
  } else if (isDocRejected) {
    finalStatus = 'failed';
    finalLabel = 'Not Approved';
    finalDesc = 'Document was rejected during review.';
  } else if (workflowState === 'VERIFICATION_FAILED') {
    finalStatus = 'warning';
    finalLabel = 'Pending Fixes';
    finalDesc = 'Resolve remaining issues to complete verification.';
  }
  const finalVerification: SimplePipelineStage = {
    id: 'final_verification',
    order: 5,
    label: 'Final Verification',
    description: finalDesc,
    status: finalStatus,
    statusLabel: finalLabel,
  };

  return [received, extracted, validated, humanVerification, finalVerification];
}
