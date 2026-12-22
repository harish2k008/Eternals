import { Prisma } from '@prisma/client';
import { prisma } from '../config/prisma.js';
import { defaultSettings, mergeSettings, type AppSettingsShape } from '../config/defaultSettings.js';
import {
  isFieldRequiredForDocument,
  schemaFor,
  type DocumentContextMeta,
  type FieldDefinition,
  type SensitivityPolicy,
} from '../config/extractionSchemas.js';
import { dismissPendingReviewNotifications, recordActivity } from '../utils/activity.js';
import { badRequest, conflict, notFound } from '../utils/errors.js';
import { cleanDbJson, cleanDbString, cleanDbText } from '../utils/textSanitize.js';
import {
  isAlreadyMasked,
  isSensitiveIdentifierField,
  maskSensitiveFieldValue,
  maskSensitiveText,
  type MaskContext,
} from '../utils/masking.js';
import {
  checkFormat,
  classifyValidationResult,
  isDateOrderInconsistencyText,
  parseDate,
  validateFields,
  type RawFieldInput,
} from './validation.service.js';
import type {
  AuthUser,
  InvoiceLineItem,
  MathValidationReport,
  StageState,
  ValidationCategory,
} from '../types/index.js';

type Severity = 'High' | 'Medium' | 'Low';

const SEVERITY_RANK: Record<Severity, number> = { High: 0, Medium: 1, Low: 2 };

function referenceRecordName(fieldKey: string, vendor: string | null): string {
  switch (fieldKey) {
    case 'tax_id':
    case 'vendor_tax_id':
      return `Vendor master · ${vendor ?? 'Vendor record'}`;
    case 'holder_name':
      return 'Registry record · Company registry';
    case 'total_amount':
    case 'declared_value':
    case 'total_value':
      return 'Related document · Workspace records';
    case 'reference_number':
      return 'Purchase order · Workspace records';
    default:
      return 'Reference record · Workspace index';
  }
}

async function getReviewSettings(userId: string): Promise<{
  confidenceThreshold: number;
  requireSensitiveApproval: boolean;
  sensitivityPolicy: SensitivityPolicy;
}> {
  const [stored, user] = await Promise.all([
    prisma.applicationSettings.findUnique({ where: { userId } }),
    prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { fullName: true, email: true, role: true } }),
  ]);
  const settings: AppSettingsShape = stored
    ? mergeSettings(defaultSettings(user), stored.data as Partial<AppSettingsShape>)
    : defaultSettings(user);
  return {
    confidenceThreshold: settings.processing.confidenceThreshold,
    requireSensitiveApproval: settings.processing.requireSensitiveApproval,
    sensitivityPolicy: settings.processing.sensitivityPolicy,
  };
}

async function getThreshold(userId: string): Promise<number> {
  return (await getReviewSettings(userId)).confidenceThreshold;
}

async function getLatestExtractionForOwnedDoc(userId: string, documentId: string) {
  const document = await prisma.document.findFirst({ where: { id: documentId, userId } });
  if (!document) throw notFound('Document not found');
  const extraction = await prisma.extractionResult.findFirst({
    where: { documentId },
    orderBy: { version: 'desc' },
    include: { fields: { orderBy: { orderIndex: 'asc' } } },
  });
  return { document, extraction };
}

/**
 * Revalidate all fields of an extraction while preserving reviewer approvals/corrections
 * and never overwriting originalValue.
 */
async function revalidateForReview(
  userId: string,
  documentId: string,
  extractionId: string,
  confidenceThreshold: number,
) {
  const [docMeta, extraction] = await Promise.all([
    prisma.document.findUniqueOrThrow({
      where: { id: documentId },
      select: { name: true, classificationReason: true, textContent: true },
    }),
    prisma.extractionResult.findUniqueOrThrow({
      where: { id: extractionId },
      include: { fields: { orderBy: { orderIndex: 'asc' } } },
    }),
  ]);
  const suspiciousValues =
    (extraction.suspiciousValues as unknown as Array<{ field: string; issue: string }>) ?? [];

  const rawFields: RawFieldInput[] = extraction.fields.map((field) => {
    const isHumanResolved = field.reviewStatus === 'approved' || field.reviewStatus === 'corrected';
    return {
      key: field.fieldKey,
      value: field.value,
      // Reviewer-approved/corrected values satisfy the confidence threshold,
      // while still undergoing all deterministic format, required-field, and arithmetic checks.
      confidence: isHumanResolved ? Math.max(field.confidence, confidenceThreshold, 95) : field.confidence,
      evidence: field.evidence,
      page: field.page,
    };
  });

  // Skip AI inconsistency flags only on fields a reviewer explicitly approved/corrected.
  const resolvedKeys = new Set(
    extraction.fields
      .filter((f) => f.reviewStatus === 'approved' || f.reviewStatus === 'corrected')
      .map((f) => f.fieldKey),
  );
  const filteredSuspicious = suspiciousValues.filter((item) => !resolvedKeys.has(item.field));

  const lineItems = Array.isArray(extraction.lineItems)
    ? (extraction.lineItems as unknown as InvoiceLineItem[])
    : [];
  const reviewSettings = await getReviewSettings(userId);
  const outcome = validateFields({
    documentType: extraction.documentType,
    fields: rawFields,
    lineItems,
    suspiciousValues: filteredSuspicious,
    confidenceThreshold,
    requireSensitiveApproval: reviewSettings.requireSensitiveApproval,
    sensitivityPolicy: reviewSettings.sensitivityPolicy,
    approvedSensitiveKeys: resolvedKeys,
    documentContext: {
      name: docMeta.name,
      classificationReason: docMeta.classificationReason,
      textContent: docMeta.textContent,
      summary: extraction.summary,
    },
  });

  await prisma.$transaction(async (tx) => {
    await tx.validationResult.deleteMany({ where: { extractionId } });
    if (outcome.results.length > 0) {
      await tx.validationResult.createMany({
        data: outcome.results.map((r) => ({
          documentId,
          extractionId,
          rule: cleanDbString(r.rule),
          fieldKey: cleanDbText(r.fieldKey),
          severity: r.severity,
          passed: r.passed,
          message: cleanDbString(r.message),
        })),
      });
    }
    for (const draft of outcome.fields) {
      const existing = extraction.fields.find((f) => f.fieldKey === draft.fieldKey);
      if (!existing) continue;
      const isHumanResolved = existing.reviewStatus === 'approved' || existing.reviewStatus === 'corrected';
      // If a reviewer approved/corrected a value AND deterministic checks still find a hard error or missing required value,
      // report it honestly and keep it unresolved (do not silently mark invalid data as validated).
      const hasHardIssue = draft.status === 'error' || draft.status === 'missing';
      const nextStatus = isHumanResolved && !hasHardIssue ? 'validated' : draft.status;
      const nextReviewStatus = hasHardIssue
        ? 'pending'
        : isHumanResolved
          ? existing.reviewStatus
          : draft.status === 'warning'
            ? 'pending'
            : draft.status === 'validated'
              ? 'not_required'
              : existing.reviewStatus;
      const nextNote = hasHardIssue
        ? draft.note
        : isHumanResolved
          ? existing.note ?? (existing.reviewStatus === 'corrected' ? 'Corrected by reviewer.' : 'Approved by reviewer.')
          : draft.note;
      await tx.extractedField.update({
        where: { id: existing.id },
        data: {
          status: nextStatus,
          reviewStatus: nextReviewStatus,
          suggestedValue: isHumanResolved && !hasHardIssue ? null : draft.suggestedValue,
          note: cleanDbText(nextNote),
        },
      });
    }
    const flaggedCount = await tx.extractedField.count({
      where: {
        extractionId,
        OR: [{ reviewStatus: 'pending' }, { status: { in: ['warning', 'error', 'missing'] } }],
      },
    });
    await tx.extractionResult.update({
      where: { id: extractionId },
      data: {
        flaggedCount,
        averageConfidence: outcome.averageConfidence,
        mathValidation: outcome.mathValidation
          ? (cleanDbJson(outcome.mathValidation) as unknown as Prisma.InputJsonValue)
          : Prisma.JsonNull,
      },
    });
  });

  const refreshed = await prisma.extractionResult.findUniqueOrThrow({
    where: { id: extractionId },
    include: { fields: { orderBy: { orderIndex: 'asc' } } },
  });
  return { extraction: refreshed, outcome };
}

/**
 * Update Stage 11 ("verification") on the latest ProcessingJob to reflect actual post-review seal or failure.
 */
async function updateLatestJobVerificationStage(
  documentId: string,
  userId: string,
  patch: {
    status: 'completed' | 'warning' | 'failed';
    output: Record<string, unknown>;
    messages: Array<{ level: 'info' | 'warning' | 'error'; text: string }>;
  },
) {
  const job = await prisma.processingJob.findFirst({
    where: { documentId, userId },
    orderBy: { createdAt: 'desc' },
  });
  if (!job) return;
  const stages = Array.isArray(job.stages) ? ([...(job.stages as unknown as StageState[])]) : [];
  const idx = stages.findIndex((s) => s.id === 'verification');
  if (idx === -1) return;
  const prevOutput =
    stages[idx].output && typeof stages[idx].output === 'object'
      ? (stages[idx].output as Record<string, unknown>)
      : {};
  stages[idx] = {
    ...stages[idx],
    status: patch.status,
    finishedAt: new Date().toISOString(),
    output: cleanDbJson({ ...prevOutput, ...patch.output }),
    messages: patch.messages,
  };
  await prisma.processingJob.update({
    where: { id: job.id },
    data: { stages: cleanDbJson(stages) as unknown as Prisma.InputJsonValue },
  });
}

export async function approveImageQuality(user: AuthUser, documentId: string, comments = '') {
  const { document, extraction } = await getLatestExtractionForOwnedDoc(user.id, documentId);
  if (document.workflowState === 'REJECTED') {
    throw conflict('Rejected documents cannot be approved.');
  }
  const note = cleanDbString(
    comments.trim() || `Image quality reviewed and confirmed legible by ${user.fullName}.`,
  );
  const now = new Date();
  await prisma.$transaction(async (tx) => {
    await tx.document.update({
      where: { id: documentId },
      data: { imageQualityNeedsReview: false },
    });
    await tx.reviewRecord.create({
      data: {
        documentId,
        reviewerId: user.id,
        fieldKey: 'image_quality',
        decision: 'approved',
        comments: note,
      },
    });
    await recordActivity(tx, {
      userId: user.id,
      documentId,
      kind: 'review',
      action: 'review.image_quality_approved',
      title: 'Image quality confirmed',
      detail: note,
      metadata: { documentName: document.name, reviewerId: user.id },
      readAt: now,
      dismissedAt: now,
    });
  });

  let finalization = null;
  if (extraction) {
    const unresolvedCount = extraction.fields.filter((f) => f.reviewStatus === 'pending').length;
    if (unresolvedCount === 0 && !document.classificationNeedsReview) {
      finalization = await runFinalVerification(user, documentId);
    }
  }
  const latest = await prisma.document.findUniqueOrThrow({ where: { id: documentId } });
  return {
    documentId,
    imageQualityNeedsReview: latest.imageQualityNeedsReview,
    workflowState: latest.workflowState,
    documentStatus: latest.status,
    verification: latest.verification,
    finalized: Boolean(finalization?.finalized),
    finalization,
  };
}

export async function runFinalVerification(user: AuthUser, documentId: string) {
  const { document, extraction } = await getLatestExtractionForOwnedDoc(user.id, documentId);
  if (!extraction) {
    throw conflict('Cannot run final verification before extraction has completed.');
  }
  if (document.workflowState === 'REJECTED') {
    throw conflict('Rejected documents cannot be finalized.');
  }
  if (document.workflowState === 'APPROVED' && document.status === 'completed') {
    return {
      finalized: true,
      alreadyApproved: true,
      documentId,
      workflowState: 'APPROVED',
      documentStatus: 'completed',
      verification: 'passed',
      approvedAt: document.approvedAt?.toISOString() ?? null,
      finalVerifiedAt: document.finalVerifiedAt?.toISOString() ?? null,
    };
  }

  const threshold = await getThreshold(user.id);
  const { extraction: refreshed, outcome } = await revalidateForReview(
    user.id,
    documentId,
    extraction.id,
    threshold,
  );

  const unresolvedPending = refreshed.fields.filter((f) => f.reviewStatus === 'pending');
  const hardErrors = refreshed.fields.filter((f) => f.status === 'error' || f.status === 'missing');

  if (document.classificationNeedsReview) {
    throw conflict('Confirm or correct the document category before finalizing verification.');
  }
  if (document.imageQualityNeedsReview) {
    throw conflict('Confirm the image quality warning before finalizing verification.');
  }
  if (unresolvedPending.length > 0) {
    throw conflict(
      `${unresolvedPending.length} required field review${unresolvedPending.length === 1 ? ' remains' : 's remain'} unresolved. Approve or correct all flagged fields first.`,
    );
  }

  const now = new Date();
  if (hardErrors.length > 0) {
    await prisma.$transaction(async (tx) => {
      await tx.document.update({
        where: { id: documentId },
        data: {
          status: 'requires_review',
          verification: 'mismatch',
          workflowState: 'VERIFICATION_FAILED',
          verificationDecision: 'human_review_required',
          verificationReason: cleanDbText(
            `${hardErrors.length} field${hardErrors.length === 1 ? '' : 's'} still failed validation checks: ${hardErrors.map((f) => f.label).join(', ')}.`,
          ),
          finalVerifiedAt: null,
          approvedAt: null,
          approvedBy: null,
        },
      });
      await tx.reviewCase.upsert({
        where: { activeDocumentId: documentId },
        create: {
          documentId,
          activeDocumentId: documentId,
          userId: user.id,
          status: 'open',
          sensitivityLevel: document.sensitivityLevel,
          reason: cleanDbString(
            `${hardErrors.length} field${hardErrors.length === 1 ? '' : 's'} failed final verification checks.`,
          ),
        },
        update: {
          status: 'open',
          reason: cleanDbString(
            `${hardErrors.length} field${hardErrors.length === 1 ? '' : 's'} failed final verification checks.`,
          ),
        },
      });
      await recordActivity(tx, {
        userId: user.id,
        documentId,
        kind: 'validation',
        action: 'verification.failed',
        title: 'Final verification failed',
        detail: `${hardErrors.length} field${hardErrors.length === 1 ? '' : 's'} still failed validation checks: ${hardErrors.map((f) => f.label).join(', ')}.`,
        metadata: {
          documentName: document.name,
          workflowState: 'VERIFICATION_FAILED',
          failedFields: hardErrors.map((f) => f.fieldKey),
        },
      });
    });
    await updateLatestJobVerificationStage(documentId, user.id, {
      status: 'failed',
      output: {
        workflowState: 'VERIFICATION_FAILED',
        finalApprovalSealed: false,
        auditType: 'final_verification_failed',
        failedFields: hardErrors.map((f) => f.fieldKey),
      },
      messages: [
        {
          level: 'error',
          text: `Final verification failed: ${hardErrors.map((f) => `${f.label} (${f.note ?? f.status})`).join('; ')}.`,
        },
      ],
    });
    return {
      finalized: false,
      workflowState: 'VERIFICATION_FAILED',
      documentId,
      documentStatus: 'requires_review',
      verification: 'mismatch',
      failedFields: hardErrors.map((f) => ({ fieldKey: f.fieldKey, label: f.label, note: f.note })),
    };
  }

  const acceptedWarnings = outcome.results
    .filter((r) => !r.passed && r.severity === 'warning')
    .map((r) => ({ rule: r.rule, fieldKey: r.fieldKey, category: r.category ?? 'optional_inconsistency', message: r.message }));
  const warningSuffix =
    acceptedWarnings.length > 0
      ? ` Accepted with ${acceptedWarnings.length} non-blocking warning${acceptedWarnings.length === 1 ? '' : 's'}: ${acceptedWarnings.map((w) => w.message).join(' ')}`
      : '';
  const sealedReason = cleanDbText(`Accepted and verified by ${user.fullName}.${warningSuffix}`);

  const sealed = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "Document" WHERE "id" = ${documentId} FOR UPDATE`;
    const freshDoc = await tx.document.findUniqueOrThrow({ where: { id: documentId } });
    if (freshDoc.workflowState === 'APPROVED' && freshDoc.status === 'completed') {
      return {
        alreadyApproved: true,
        approvedAt: freshDoc.approvedAt?.toISOString() ?? null,
        finalVerifiedAt: freshDoc.finalVerifiedAt?.toISOString() ?? null,
      };
    }
    await tx.document.update({
      where: { id: documentId },
      data: {
        status: 'completed',
        verification: 'passed',
        workflowState: 'APPROVED',
        verificationDecision: 'accepted',
        verificationReason: sealedReason,
        approvedBy: user.id,
        approvedAt: now,
        finalVerifiedAt: now,
        confidence: outcome.averageConfidence,
      },
    });
    await tx.reviewCase.updateMany({
      where: { activeDocumentId: documentId },
      data: {
        status: 'accepted',
        activeDocumentId: null,
        reviewerId: user.id,
        reviewedAt: now,
        comments: sealedReason,
      },
    });
    await tx.extractionResult.update({
      where: { id: refreshed.id },
      data: { flaggedCount: 0, averageConfidence: outcome.averageConfidence },
    });
    await dismissPendingReviewNotifications(tx, user.id, documentId, now);
    await recordActivity(tx, {
      userId: user.id,
      documentId,
      kind: 'validation',
      action: 'verification.sealed',
      title: 'Final verification sealed',
      detail: `All required reviews resolved by ${user.fullName}. Document passed final verification and is APPROVED.${warningSuffix}`,
      metadata: {
        documentName: document.name,
        workflowState: 'APPROVED',
        auditType: 'final_approval_seal',
        approvedBy: user.id,
        ...(acceptedWarnings.length > 0 ? { acceptedWarnings } : {}),
      },
      readAt: now,
      dismissedAt: now,
    });
    return {
      alreadyApproved: false,
      approvedAt: now.toISOString(),
      finalVerifiedAt: now.toISOString(),
    };
  });

  if (sealed.alreadyApproved) {
    return {
      finalized: true,
      alreadyApproved: true,
      documentId,
      workflowState: 'APPROVED',
      documentStatus: 'completed',
      verification: 'passed',
      approvedAt: sealed.approvedAt,
      finalVerifiedAt: sealed.finalVerifiedAt,
    };
  }

  await updateLatestJobVerificationStage(documentId, user.id, {
    status: 'completed',
    output: {
      workflowState: 'APPROVED',
      documentStatus: 'completed',
      verification: 'passed',
      finalApprovalSealed: true,
      auditType: 'final_approval_seal',
      approvedBy: user.fullName,
      approvedAt: now.toISOString(),
      flaggedCount: 0,
      ...(acceptedWarnings.length > 0 ? { acceptedWarnings } : {}),
    },
    messages: [
      {
        level: 'info',
        text: `Final verification sealed after human review approval by ${user.fullName}. Audit trail recorded.${warningSuffix}`,
      },
    ],
  });

  return {
    finalized: true,
    alreadyApproved: false,
    documentId,
    workflowState: 'APPROVED',
    documentStatus: 'completed',
    verification: 'passed',
    approvedAt: now.toISOString(),
    finalVerifiedAt: now.toISOString(),
    ...(acceptedWarnings.length > 0 ? { acceptedWarnings } : {}),
  };
}

type ReasonCategory =
  | 'missing'
  | 'unreadable'
  | 'conflict'
  | 'date_inconsistency'
  | 'math_mismatch'
  | 'format_error'
  | 'sensitive'
  | 'expired'
  | 'low_confidence'
  | 'verified'
  | 'unknown';

/**
 * Detects legacy persisted records where an optional invoice due-date vs. issue-date
 * ordering inconsistency was previously stored as an error (`ai_inconsistency`).
 */
function isLegacyOptionalDateOrderError(input: {
  documentType: string;
  fieldKey: string;
  fieldStatus: string;
  fieldValue: string | null;
  fieldNote: string | null;
  issueDateValue: string | null;
  dueDateValue: string | null;
  failedRules: Array<{ rule: string; message: string }>;
}): boolean {
  if (input.documentType !== 'Invoice') return false;
  if (input.fieldKey !== 'due_date' && input.fieldKey !== 'issue_date') return false;
  if (input.fieldStatus !== 'error') return false;
  const issueParsed = parseDate(input.issueDateValue);
  const dueParsed = parseDate(input.dueDateValue);
  if (!issueParsed || !dueParsed || dueParsed.getTime() >= issueParsed.getTime()) return false;
  if (input.failedRules.length > 0) {
    const hasOnlyDateOrderRules = input.failedRules.every(
      (r) =>
        r.rule === 'date_order_inconsistency' ||
        (r.rule === 'ai_inconsistency' && isDateOrderInconsistencyText(r.message)),
    );
    return hasOnlyDateOrderRules;
  }
  return isDateOrderInconsistencyText(input.fieldNote);
}

const MATH_RULES = new Set([
  'line_item_calculation',
  'item_calculation',
  'invoice_subtotal',
  'invoice_tax',
  'invoice_multi_tax',
  'arithmetic_total',
]);

function describeExpectedRequirement(
  documentType: string,
  def: FieldDefinition | undefined,
  isRequired: boolean,
  rules: string[],
): string {
  if (rules.some((r) => r === 'sensitive_data_authorization')) {
    return 'Authorized reviewer confirmation required (sensitive information).';
  }
  const typeLabel = (() => {
    switch (def?.type) {
      case 'date':
        return 'a valid date';
      case 'email':
        return 'a valid email address';
      case 'tax_id':
        return 'a valid tax ID / GSTIN format';
      case 'currency':
        return 'a valid monetary amount';
      case 'number':
        return 'a valid numeric value';
      case 'percent':
        return 'a valid percentage';
      default:
        return 'a readable text value';
    }
  })();
  if (rules.some((r) => r === 'date_order_inconsistency')) {
    return 'Optional for Invoice — if present, should be a valid date on or after the invoice date.';
  }
  if (rules.some((r) => MATH_RULES.has(r))) {
    return `Must reconcile with calculated invoice totals (${typeLabel}).`;
  }
  return isRequired
    ? `Required for ${documentType} — must be ${typeLabel}.`
    : `Optional for ${documentType} — if present, must be ${typeLabel}.`;
}

function buildFieldReviewDetails(input: {
  documentType: string;
  fieldLabel: string;
  value: string | null;
  suggestedValue: string | null;
  confidence: number;
  threshold: number;
  effectiveStatus: string;
  originalStatus: string;
  note: string | null;
  page: number;
  regionId: string;
  def: FieldDefinition | undefined;
  isRequired: boolean;
  failedRules: Array<{ rule: string; message: string }>;
  imageUnreadable: boolean;
  ocrTextShort: boolean;
}): {
  issueCategory: ReasonCategory;
  expectedRequirement: string;
  reasonForReview: string;
  reviewerGuidance: string;
} {
  const ruleNames = input.failedRules.map((r) => r.rule);
  const expectedRequirement = describeExpectedRequirement(
    input.documentType,
    input.def,
    input.isRequired,
    ruleNames,
  );
  const lowerLabel = input.fieldLabel.toLowerCase();
  const valueText = input.value?.trim() ?? '';
  const where = `page ${input.page}${input.regionId ? ` (${input.regionId})` : ''}`;

  if (input.effectiveStatus === 'validated' && input.originalStatus !== 'validated') {
    return {
      issueCategory: 'verified',
      expectedRequirement,
      reasonForReview: `No longer flagged under ${input.documentType}-specific validation rules.`,
      reviewerGuidance: 'No correction is needed for this field.',
    };
  }

  // 1. Missing required field (distinguish unreadable image vs not found in document)
  if (input.effectiveStatus === 'missing') {
    if (input.imageUnreadable || input.ocrTextShort) {
      return {
        issueCategory: 'unreadable',
        expectedRequirement,
        reasonForReview: `The ${lowerLabel} could not be read reliably because the document image is blurry, low resolution, or lacks readable text.`,
        reviewerGuidance: `Inspect ${where} on the original document to check whether the ${lowerLabel} is legible, then Reject if it cannot be verified.`,
      };
    }
    return {
      issueCategory: 'missing',
      expectedRequirement,
      reasonForReview: `The ${lowerLabel} could not be extracted from the source document.`,
      reviewerGuidance: `Inspect ${where} on the original document to confirm whether the ${lowerLabel} is present; Reject if it is genuinely missing.`,
    };
  }

  // 2. Invoice math mismatch (use exact persisted calculation message)
  const mathRule = input.failedRules.find((r) => MATH_RULES.has(r.rule));
  if (mathRule) {
    return {
      issueCategory: 'math_mismatch',
      expectedRequirement,
      reasonForReview: mathRule.message,
      reviewerGuidance: `Compare the line items, subtotal, tax, discount, and grand total on ${where} against the calculation above.`,
    };
  }

  // 2b. Optional invoice due-date earlier than issue-date (non-blocking inconsistency)
  const dateOrderRule = input.failedRules.find(
    (r) => r.rule === 'date_order_inconsistency' || isDateOrderInconsistencyText(r.message),
  );
  if (
    dateOrderRule &&
    input.documentType === 'Invoice' &&
    input.effectiveStatus === 'warning'
  ) {
    return {
      issueCategory: 'date_inconsistency',
      expectedRequirement: 'Optional for Invoice — if present, should be a valid date on or after the invoice date.',
      reasonForReview: dateOrderRule.message,
      reviewerGuidance: `Inspect both the invoice date and due date on the original source document (${where}). Accept to keep both extracted dates with this warning recorded in the audit history, or Reject if the invoice is invalid.`,
    };
  }

  // 3. Conflicting information (AI inconsistency or reference record mismatch)
  const conflictRule = input.failedRules.find((r) => r.rule === 'ai_inconsistency');
  if (input.suggestedValue) {
    return {
      issueCategory: 'conflict',
      expectedRequirement,
      reasonForReview: `The extracted ${lowerLabel} ("${valueText || '—'}") conflicts with "${input.suggestedValue}" found in reference checks.`,
      reviewerGuidance: `Verify which value actually appears on ${where} and matches the corresponding reference record.`,
    };
  }
  if (conflictRule) {
    return {
      issueCategory: 'conflict',
      expectedRequirement,
      reasonForReview: conflictRule.message,
      reviewerGuidance: `Check ${where} carefully for contradictory or altered entries affecting the ${lowerLabel}.`,
    };
  }

  // 4. Format validation failure (use exact extracted value + rule)
  const formatRule = input.failedRules.find((r) => r.rule.startsWith('format_'));
  if (formatRule || input.effectiveStatus === 'error') {
    const specificMsg =
      formatRule?.message ??
      (input.note && input.note.trim() ? input.note.trim() : null);
    return {
      issueCategory: specificMsg ? 'format_error' : 'unknown',
      expectedRequirement,
      reasonForReview: specificMsg
        ? specificMsg.includes(valueText) || !valueText
          ? specificMsg
          : `The extracted ${lowerLabel} ("${valueText}") failed validation: ${specificMsg}`
        : 'Reason could not be determined – manual inspection required',
      reviewerGuidance: `Inspect the printed ${lowerLabel} on ${where} and confirm whether it matches a valid format.`,
    };
  }

  // 5. Sensitive information authorization
  if (ruleNames.includes('sensitive_data_authorization')) {
    return {
      issueCategory: 'sensitive',
      expectedRequirement,
      reasonForReview: `The ${lowerLabel} contains sensitive information and requires authorized human confirmation before verification.`,
      reviewerGuidance: `Confirm you are authorized to verify this document and that the ${lowerLabel} on ${where} matches the source record.`,
    };
  }

  // 6. Expired date warning
  const expiryRule = input.failedRules.find((r) => r.rule === 'date_in_past');
  if (expiryRule) {
    return {
      issueCategory: 'expired',
      expectedRequirement,
      reasonForReview: `The extracted ${lowerLabel} ("${valueText}") is in the past and requires confirmation.`,
      reviewerGuidance: `Verify on ${where} whether an expired document should be accepted or rejected.`,
    };
  }

  // 7. Low extraction confidence
  if (input.confidence < input.threshold || ruleNames.includes('confidence_threshold')) {
    return {
      issueCategory: 'low_confidence',
      expectedRequirement,
      reasonForReview: `The extracted ${lowerLabel}${valueText ? ` ("${valueText}")` : ''} has ${input.confidence.toFixed(1)}% confidence (below the ${input.threshold}% threshold) and requires confirmation.`,
      reviewerGuidance: `Compare "${valueText || '—'}" against the original text on ${where} before accepting or rejecting.`,
    };
  }

  // 8. Non-empty persisted note fallback (only if meaningful and non-generic)
  const genericNotes = new Set([
    'needs review',
    'verification required',
    'low confidence',
    'validation failed',
  ]);
  const cleanNote = input.note?.trim() ?? '';
  if (cleanNote && !genericNotes.has(cleanNote.toLowerCase())) {
    return {
      issueCategory: 'unknown',
      expectedRequirement,
      reasonForReview: cleanNote,
      reviewerGuidance: `Inspect the ${lowerLabel} on ${where} before choosing Accept or Reject.`,
    };
  }

  return {
    issueCategory: 'unknown',
    expectedRequirement,
    reasonForReview: 'Reason could not be determined – manual inspection required',
    reviewerGuidance: `Inspect the ${lowerLabel} on ${where} on the original document before deciding.`,
  };
}

export async function listReviewCases(user: AuthUser) {
  const threshold = await getThreshold(user.id);
  // Query backed by ReviewCase.activeDocumentId UNIQUE constraint — guarantees
  // at most ONE active Human Verification entry per document at the database level.
  const openCases = await prisma.reviewCase.findMany({
    where: {
      userId: user.id,
      status: 'open',
      activeDocumentId: { not: null },
    },
    include: {
      document: {
        include: {
          extractions: {
            orderBy: { version: 'desc' },
            take: 1,
            include: {
              fields: { orderBy: { orderIndex: 'asc' } },
              validations: {
                where: {
                  OR: [
                    { passed: false },
                    {
                      rule: {
                        in: [
                          'due_date_past_info',
                          'ai_future_date_rejected',
                          'ai_date_order_rejected',
                          'ai_date_order_superseded',
                        ],
                      },
                    },
                  ],
                },
                orderBy: { createdAt: 'asc' },
              },
            },
          },
          audits: {
            orderBy: { createdAt: 'asc' },
            include: { user: { select: { fullName: true } } },
            take: 40,
          },
        },
      },
    },
    orderBy: { updatedAt: 'desc' },
  });

  const cases = openCases.map((reviewCase) => {
    const doc = reviewCase.document;
    const extraction = doc.extractions[0];
    const fields = extraction?.fields ?? [];
    const allValidations = extraction?.validations ?? [];
    const failedValidations = allValidations.filter((v) => !v.passed);
    const informationalWarningsCount = allValidations.filter(
      (v) => classifyValidationResult(v.rule, v.severity, v.passed) === 'informational_warning',
    ).length;
    const validationsByField = new Map<string, Array<{ rule: string; message: string }>>();
    for (const v of failedValidations) {
      if (!v.fieldKey) continue;
      if (!validationsByField.has(v.fieldKey)) validationsByField.set(v.fieldKey, []);
      validationsByField.get(v.fieldKey)!.push({ rule: v.rule, message: v.message });
    }
    const imageQualityIssues = Array.isArray(doc.imageQualityIssues)
      ? (doc.imageQualityIssues as Array<{ code?: string; message?: string }>)
      : [];
    const imageUnreadable =
      Boolean(doc.imageQualityNeedsReview) ||
      imageQualityIssues.some((i) => i.code === 'blur' || i.code === 'poor_readability' || i.code === 'low_resolution' || i.code === 'unreadable_image');
    const ocrTextShort = (doc.textContent?.trim().length ?? 0) < 20 && doc.mimeType.startsWith('image/');
    const schemaDefs = new Map(schemaFor(doc.documentType).map((d) => [d.key, d]));

    const docContext: DocumentContextMeta = {
      name: doc.name,
      classificationReason: doc.classificationReason,
      textContent: doc.textContent,
      summary: extraction?.summary ?? null,
      fields: fields.map((f) => ({ key: f.fieldKey, value: f.value })),
    };
    const idType = fields.find((f) => f.fieldKey === 'id_type')?.value ?? null;
    const maskCtx: MaskContext = {
      documentType: doc.documentType,
      documentName: doc.name,
      idType,
    };
    const issueDateField = fields.find((f) => f.fieldKey === 'issue_date') ?? null;
    const dueDateField = fields.find((f) => f.fieldKey === 'due_date') ?? null;

    const relevantFields = fields.filter(
      (field) =>
        field.status === 'warning' ||
        field.status === 'error' ||
        field.status === 'missing' ||
        field.reviewStatus === 'pending' ||
        field.reviewStatus === 'approved' ||
        field.reviewStatus === 'corrected',
    );

    const flags = relevantFields.map((field) => {
      const def = schemaDefs.get(field.fieldKey);
      const isRequired = def ? isFieldRequiredForDocument(doc.documentType, def, docContext) : false;
      const formatError = def && field.value && field.value.trim() ? checkFormat(def, field.value.trim()) : null;
      const fieldRules = validationsByField.get(field.fieldKey) ?? [];
      const legacyDateOrderWarning = isLegacyOptionalDateOrderError({
        documentType: doc.documentType,
        fieldKey: field.fieldKey,
        fieldStatus: field.status,
        fieldValue: field.value,
        fieldNote: field.note,
        issueDateValue: issueDateField?.value ?? null,
        dueDateValue: dueDateField?.value ?? null,
        failedRules: fieldRules,
      });
      const effectiveStatus =
        field.status === 'missing' && !isRequired && !field.value
          ? 'validated'
          : field.status === 'error' && def?.type === 'date' && field.value && !formatError && field.note?.includes('recognised date')
            ? 'validated'
            : legacyDateOrderWarning
              ? 'warning'
              : field.status;
      const normalizedFieldRules = legacyDateOrderWarning
        ? [
            {
              rule: 'date_order_inconsistency',
              message: `Due date (${dueDateField?.value?.trim() ?? field.value?.trim() ?? ''}) is earlier than the invoice date (${issueDateField?.value?.trim() ?? ''}). This is a non-blocking optional-field inconsistency; both extracted dates were preserved as printed.`,
            },
          ]
        : fieldRules;
      const isDateOrderFlag =
        doc.documentType === 'Invoice' &&
        effectiveStatus === 'warning' &&
        (legacyDateOrderWarning ||
          normalizedFieldRules.some(
            (r) =>
              r.rule === 'date_order_inconsistency' ||
              (r.rule === 'ai_inconsistency' && isDateOrderInconsistencyText(r.message)),
          ));
      const severity: Severity =
        effectiveStatus === 'error' || effectiveStatus === 'missing' || field.confidence < 82 ? 'High' : 'Medium';
      const extractedValue = field.value && field.value.trim() ? field.value.trim() : 'Missing';
      const details = buildFieldReviewDetails({
        documentType: doc.documentType,
        fieldLabel: field.label,
        value: field.value,
        suggestedValue: field.suggestedValue,
        confidence: field.confidence,
        threshold,
        effectiveStatus,
        originalStatus: field.status,
        note: field.note,
        page: field.page,
        regionId: field.regionId,
        def,
        isRequired,
        failedRules: normalizedFieldRules,
        imageUnreadable,
        ocrTextShort,
      });
      const validationCategory: ValidationCategory | undefined =
        effectiveStatus === 'missing' || effectiveStatus === 'error'
          ? 'mandatory_error'
          : effectiveStatus === 'warning'
            ? 'optional_inconsistency'
            : undefined;
      const maskedExtractedValue =
        effectiveStatus === 'missing' || !field.value?.trim()
          ? 'Missing'
          : maskSensitiveFieldValue(field.fieldKey, field.value.trim(), doc.documentType, maskCtx) ?? 'Missing';
      const maskedOriginalValue = field.originalValue
        ? maskSensitiveFieldValue(field.fieldKey, field.originalValue, doc.documentType, maskCtx) ?? undefined
        : undefined;
      const maskedSuggestedValue = field.suggestedValue
        ? maskSensitiveFieldValue(field.fieldKey, field.suggestedValue, doc.documentType, maskCtx) ?? undefined
        : undefined;
      const issue = maskSensitiveText(details.reasonForReview, maskCtx);
      const reasonForReview = maskSensitiveText(details.reasonForReview, maskCtx);
      const explanation = maskSensitiveText(details.reviewerGuidance, maskCtx);
      const evidence = [
        {
          label: 'Source document',
          documentName: doc.name,
          reference: `Page ${field.page} · Region ${field.regionId}`,
          snippet: maskSensitiveText(
            field.evidence?.trim() ||
              (effectiveStatus === 'missing'
                ? `No text matching "${field.label}" was extracted from page ${field.page}.`
                : `${field.label}: ${maskedExtractedValue}`),
            maskCtx,
          ),
        },
      ];
      if (isDateOrderFlag && issueDateField?.value?.trim()) {
        evidence.push({
          label: 'Invoice date evidence',
          documentName: doc.name,
          reference: `Page ${issueDateField.page} · Region ${issueDateField.regionId}`,
          snippet: maskSensitiveText(
            issueDateField.evidence?.trim() || `${issueDateField.label}: ${issueDateField.value.trim()}`,
            maskCtx,
          ),
        });
      }
      if (maskedSuggestedValue) {
        evidence.push({
          label: 'Reference record',
          documentName: referenceRecordName(field.fieldKey, doc.vendor),
          reference: 'Matched field value',
          snippet: `${field.label}: ${maskedSuggestedValue}`,
        });
      } else {
        evidence.push({
          label: 'Extraction reliability',
          documentName: doc.name,
          reference: `Auto-approval threshold ${threshold}%`,
          snippet: `Field reliability ${field.confidence.toFixed(1)}% · ${issue}`,
        });
      }
      const comparisonDates =
        isDateOrderFlag && issueDateField?.value?.trim() && dueDateField?.value?.trim()
          ? {
              issueDateLabel: issueDateField.label || 'Invoice date',
              issueDateValue: issueDateField.value.trim(),
              issueDatePage: issueDateField.page,
              issueDateRegionId: issueDateField.regionId,
              dueDateLabel: dueDateField.label || 'Due date',
              dueDateValue: dueDateField.value.trim(),
              dueDatePage: dueDateField.page,
              dueDateRegionId: dueDateField.regionId,
            }
          : undefined;
      return {
        id: `${doc.id}-${field.fieldKey}`,
        fieldId: field.fieldKey,
        fieldLabel: field.label,
        group: field.groupName,
        extractedValue: maskedExtractedValue,
        originalValue: maskedOriginalValue,
        suggestedValue: maskedSuggestedValue,
        isMasked: isSensitiveIdentifierField(field.fieldKey, doc.documentType, maskCtx) && Boolean(field.value?.trim()),
        confidence: Math.round(field.confidence * 10) / 10,
        status: effectiveStatus,
        reviewStatus: effectiveStatus === 'validated' && field.status !== 'validated' ? 'not_required' : field.reviewStatus,
        reviewDecision: field.reviewDecision ?? undefined,
        reviewedBy: field.reviewedBy ?? undefined,
        reviewedByName: field.reviewedByName ?? undefined,
        reviewedAt: field.reviewedAt?.toISOString() ?? undefined,
        correctionReason: field.correctionReason ? maskSensitiveText(field.correctionReason, maskCtx) : undefined,
        isRequired,
        issueCategory: details.issueCategory,
        validationCategory,
        comparisonDates,
        expectedRequirement: details.expectedRequirement,
        reviewerGuidance: explanation,
        issue,
        reasonForReview,
        explanation,
        severity,
        page: field.page,
        regionId: field.regionId,
        evidence,
      };
    });

    const flagByFieldId = new Map(flags.map((f) => [f.fieldId, f]));
    const allFields = fields.map((field) => {
      const flagged = flagByFieldId.get(field.fieldKey);
      if (flagged) {
        return {
          ...flagged,
          isFlagged: true,
          needsAttention:
            flagged.status === 'missing' ||
            flagged.status === 'error' ||
            flagged.status === 'warning' ||
            flagged.reviewStatus === 'pending',
        };
      }
      const def = schemaDefs.get(field.fieldKey);
      const isRequired = def ? isFieldRequiredForDocument(doc.documentType, def, docContext) : false;
      const hasValue = Boolean(field.value && field.value.trim());
      const maskedValue = hasValue
        ? maskSensitiveFieldValue(field.fieldKey, field.value!.trim(), doc.documentType, maskCtx) ?? 'Not present'
        : 'Not present';
      const maskedOriginal = field.originalValue
        ? maskSensitiveFieldValue(field.fieldKey, field.originalValue, doc.documentType, maskCtx) ?? undefined
        : undefined;
      const maskedEvidence =
        field.evidence?.trim()
          ? maskSensitiveText(field.evidence.trim(), maskCtx)
          : hasValue
            ? maskSensitiveText(`${field.label}: ${maskedValue}`, maskCtx)
            : '';
      return {
        id: `${doc.id}-${field.fieldKey}`,
        fieldId: field.fieldKey,
        fieldLabel: field.label,
        group: field.groupName,
        extractedValue: maskedValue,
        originalValue: maskedOriginal,
        suggestedValue: undefined,
        isMasked: isSensitiveIdentifierField(field.fieldKey, doc.documentType, maskCtx) && hasValue,
        confidence: hasValue ? Math.round(field.confidence * 10) / 10 : 0,
        status: 'validated',
        reviewStatus: field.reviewStatus,
        reviewDecision: field.reviewDecision ?? undefined,
        reviewedBy: field.reviewedBy ?? undefined,
        reviewedByName: field.reviewedByName ?? undefined,
        reviewedAt: field.reviewedAt?.toISOString() ?? undefined,
        correctionReason: field.correctionReason ? maskSensitiveText(field.correctionReason, maskCtx) : undefined,
        isRequired,
        isFlagged: false,
        needsAttention: false,
        issueCategory: 'verified',
        validationCategory: undefined,
        comparisonDates: undefined,
        expectedRequirement: undefined,
        reviewerGuidance: undefined,
        issue: '',
        reasonForReview: undefined,
        explanation: '',
        severity: 'Low' as Severity,
        page: field.page,
        regionId: field.regionId,
        evidence: maskedEvidence
          ? [
              {
                label: 'Source document',
                documentName: doc.name,
                reference: `Page ${field.page} · Region ${field.regionId}`,
                snippet: maskedEvidence,
              },
            ]
          : [],
      };
    });

    const unresolvedCount = flags.filter((f) => f.reviewStatus === 'pending').length;
    const resolvedCount = flags.filter((f) => f.reviewStatus === 'approved' || f.reviewStatus === 'corrected').length;
    const attentionCount = flags.filter(
      (f) => f.status === 'missing' || f.status === 'error' || f.status === 'warning' || f.reviewStatus === 'pending',
    ).length;
    const blockingFields = flags.filter((f) => f.status === 'missing' || f.status === 'error');
    const optionalInconsistencyFields = flags.filter((f) => f.status === 'warning');
    const validationSummary = {
      mandatoryErrors: blockingFields.length,
      optionalInconsistencies: optionalInconsistencyFields.length,
      informationalWarnings: informationalWarningsCount,
    };
    const blockingReasons: string[] = [];
    if (doc.classificationNeedsReview) {
      blockingReasons.push(
        doc.classificationReason?.trim() || 'Document category could not be confirmed automatically.',
      );
    }
    for (const bf of blockingFields) {
      blockingReasons.push(bf.reasonForReview);
    }
    const attentionReasons: string[] = [];
    const addUniqueReason = (text: string | null | undefined) => {
      const cleaned = text?.trim();
      if (cleaned && !attentionReasons.includes(cleaned)) attentionReasons.push(cleaned);
    };
    if (doc.imageQualityNeedsReview) {
      if (imageQualityIssues.length > 0) {
        for (const iq of imageQualityIssues) {
          addUniqueReason(iq.message);
        }
      } else {
        addUniqueReason(
          'The document image quality is insufficient to reliably read the required information.',
        );
      }
    }
    if (doc.classificationNeedsReview) {
      addUniqueReason(
        doc.classificationReason?.trim() ||
          `Document category "${doc.documentType}" needs confirmation before verification.`,
      );
    }
    const mathReport = (extraction?.mathValidation as unknown as MathValidationReport | null) ?? null;
    if (mathReport?.applicable && !mathReport.passed) {
      for (const check of mathReport.checks.filter((c) => !c.passed)) {
        addUniqueReason(check.message);
      }
    }
    const rawMeta =
      extraction?.rawOutput && typeof extraction.rawOutput === 'object'
        ? (extraction.rawOutput as {
            containsHandwriting?: boolean;
            handwritingUncertainty?: Array<{ excerpt?: string; reason?: string }>;
            hasUnreadableMarkers?: boolean;
            recognitionFailed?: boolean;
          })
        : null;
    if (rawMeta?.recognitionFailed) {
      addUniqueReason(
        'Handwritten content could not be reliably recognized. Manual inspection is required.',
      );
    }
    if (rawMeta?.containsHandwriting) {
      if (rawMeta.hasUnreadableMarkers || /\[(?:unclear|unreadable)\]/i.test(extraction?.rawText ?? '')) {
        addUniqueReason(
          'Handwritten text contains unreadable words marked [Unclear] — inspect the original image before deciding.',
        );
      }
      if (Array.isArray(rawMeta.handwritingUncertainty) && rawMeta.handwritingUncertainty.length > 0) {
        for (const item of rawMeta.handwritingUncertainty) {
          addUniqueReason(
            item.reason
              ? `Uncertain handwriting (${item.excerpt || 'excerpt'}): ${item.reason}`
              : `Uncertain handwriting reading: "${item.excerpt || '[Unclear]'}"`,
          );
        }
      }
    }
    for (const flag of flags) {
      if (flag.status === 'missing' || flag.status === 'error' || flag.status === 'warning' || flag.reviewStatus === 'pending') {
        addUniqueReason(flag.reasonForReview);
      }
    }
    if (attentionReasons.length === 0 && reviewCase.reason?.trim()) {
      const lowerCaseReason = reviewCase.reason.trim().toLowerCase();
      if (
        !['needs review', 'verification required', 'low confidence', 'validation failed', 'requires human verification.'].includes(
          lowerCaseReason,
        )
      ) {
        addUniqueReason(reviewCase.reason);
      }
    }
    if (attentionReasons.length === 0 && attentionCount > 0) {
      addUniqueReason('Reason could not be determined – manual inspection required');
    }
    const attentionSummary =
      attentionReasons.length === 0
        ? 'No blocking issues remain under the current document-specific rules. Confirm the source document and choose Accept or Reject.'
        : attentionReasons.length === 1
          ? attentionReasons[0]
          : `${attentionReasons.length} specific issues require inspection on this document before deciding.`;
    const canAccept = blockingReasons.length === 0;
    const priority: Severity = flags.some((flag) => flag.reviewStatus === 'pending' && flag.severity === 'High')
      ? 'High'
      : unresolvedCount > 0 || blockingFields.length > 0
        ? 'Medium'
        : 'Low';

    const history = doc.audits
      .filter((audit) =>
        [
          'validation.passed',
          'processing.completed_pending_review',
          'verification.sealed',
          'verification.failed',
          'review.required',
          'review.approved',
          'review.rejected',
          'review.field_approved',
          'field.corrected',
          'validation.rerun',
          'extraction.completed',
          'processing.failed',
        ].includes(audit.action),
      )
      .map((audit) => ({
        id: audit.id,
        action: audit.title,
        actor:
          audit.action === 'field.corrected' ||
          audit.action === 'validation.rerun' ||
          audit.action === 'review.field_approved' ||
          audit.action.startsWith('review.approved') ||
          audit.action.startsWith('review.rejected')
            ? audit.user?.fullName ?? 'Reviewer'
            : 'Eternals pipeline',
        timestamp: audit.createdAt.toISOString(),
        note: audit.detail ? maskSensitiveText(audit.detail, maskCtx) : audit.detail,
      }));

      return {
        id: reviewCase.id,
        reviewCaseId: reviewCase.id,
        documentId: doc.id,
        workflowState: doc.workflowState,
        sensitivityLevel: reviewCase.sensitivityLevel,
        verificationDecision: doc.verificationDecision,
        verificationReason: maskSensitiveText(attentionSummary, maskCtx),
        attentionSummary: maskSensitiveText(attentionSummary, maskCtx),
        attentionReasons: attentionReasons.map((r) => maskSensitiveText(r, maskCtx)),
        classificationNeedsReview: doc.classificationNeedsReview,
        imageQualityScore: doc.imageQualityScore,
        imageQualityStatus: doc.imageQualityStatus,
        imageQualityIssues: Array.isArray(doc.imageQualityIssues) ? doc.imageQualityIssues : null,
        imageQualityNeedsReview: doc.imageQualityNeedsReview,
        mathValidation: (extraction?.mathValidation as unknown as MathValidationReport | null) ?? null,
        priority,
        flags,
        allFields,
        totalFieldsCount: allFields.length,
        totalFlaggedCount: flags.length,
        attentionCount,
        resolvedCount,
        unresolvedCount,
        canAccept,
        blockingReasons: blockingReasons.map((r) => maskSensitiveText(r, maskCtx)),
        validationSummary,
        canFinalizeApproval:
          canAccept && unresolvedCount === 0 && !doc.classificationNeedsReview && !doc.imageQualityNeedsReview,
        submittedAt: (doc.updatedAt ?? doc.createdAt).toISOString(),
        history,
      };
  });

  return cases.sort((a, b) => {
    const rank = SEVERITY_RANK[a.priority] - SEVERITY_RANK[b.priority];
    if (rank !== 0) return rank;
    return new Date(b.submittedAt).getTime() - new Date(a.submittedAt).getTime();
  });
}

export async function listDecisions(userId: string) {
  const records = await prisma.reviewRecord.findMany({
    where: { document: { userId }, fieldKey: null },
    include: { reviewer: { select: { fullName: true } }, document: { select: { name: true } } },
    orderBy: { createdAt: 'desc' },
    take: 30,
  });
  const decisions: Record<
    string,
    {
      documentId: string;
      decision: 'approved' | 'rejected';
      comments: string;
      reviewer: string;
      decidedAt: string;
    }
  > = {};
  for (const record of records) {
    if (decisions[record.documentId]) continue;
    decisions[record.documentId] = {
      documentId: record.documentId,
      decision: record.decision === 'rejected' ? 'rejected' : 'approved',
      comments: maskSensitiveText(record.comments),
      reviewer: record.reviewer.fullName,
      decidedAt: record.createdAt.toISOString(),
    };
  }
  return {
    decisions,
    recent: records.map((record) => ({
      id: record.id,
      documentId: record.documentId,
      documentName: record.document.name,
      decision: record.decision,
      comments: maskSensitiveText(record.comments),
      reviewer: record.reviewer.fullName,
      decidedAt: record.createdAt.toISOString(),
    })),
  };
}

export async function approveFieldReview(
  user: AuthUser,
  documentId: string,
  fieldKey: string,
  comments = '',
) {
  const { document, extraction } = await getLatestExtractionForOwnedDoc(user.id, documentId);
  if (!extraction) throw notFound('This document has no extraction result yet.');
  if (document.workflowState === 'REJECTED') {
    throw conflict('Rejected documents cannot be reviewed.');
  }
  const field = extraction.fields.find((f) => f.fieldKey === fieldKey);
  if (!field) throw notFound('Extracted field not found.');

  const schemaDefs = new Map(schemaFor(document.documentType).map((d) => [d.key, d]));
  const docContext: DocumentContextMeta = {
    name: document.name,
    classificationReason: document.classificationReason,
    textContent: document.textContent,
    summary: extraction.summary,
    fields: extraction.fields.map((f) => ({ key: f.fieldKey, value: f.value })),
  };
  const fieldDef = schemaDefs.get(field.fieldKey);
  const isRequired = fieldDef ? isFieldRequiredForDocument(document.documentType, fieldDef, docContext) : false;
  const formatIssue = fieldDef && field.value && field.value.trim() ? checkFormat(fieldDef, field.value.trim()) : null;
  const issueDateValue = extraction.fields.find((f) => f.fieldKey === 'issue_date')?.value ?? null;
  const dueDateValue = extraction.fields.find((f) => f.fieldKey === 'due_date')?.value ?? null;
  const fieldFailedRules = await prisma.validationResult.findMany({
    where: { extractionId: extraction.id, fieldKey: field.fieldKey, passed: false },
    select: { rule: true, message: true },
  });
  const isLegacyDateOrder = isLegacyOptionalDateOrderError({
    documentType: document.documentType,
    fieldKey: field.fieldKey,
    fieldStatus: field.status,
    fieldValue: field.value,
    fieldNote: field.note,
    issueDateValue,
    dueDateValue,
    failedRules: fieldFailedRules,
  });
  if (isRequired && (!field.value || !field.value.trim())) {
    throw conflict(
      `Cannot accept "${field.label}" because this required field is missing. Reject the document or provide the missing value.`,
    );
  }
  if (
    field.status === 'error' &&
    !isLegacyDateOrder &&
    (formatIssue !== null || !field.note?.includes('recognised date'))
  ) {
    throw conflict(
      `Cannot accept "${field.label}" because mandatory validation failed (${formatIssue ?? field.note ?? 'invalid value'}).`,
    );
  }

  // Atomic duplicate-approval protection: reject repeated approval of an already approved field
  // (including fields whose reviewStatus returned to pending due to a hard validation error).
  if (field.reviewStatus === 'approved' || field.reviewDecision === 'approved') {
    throw conflict(`Field "${field.label}" has already been approved.`);
  }

  const trimmedComments = cleanDbString(comments.trim());
  const now = new Date();
  const threshold = await getThreshold(user.id);

  await prisma.$transaction(async (tx) => {
    const updated = await tx.extractedField.updateMany({
      where: {
        id: field.id,
        reviewStatus: { not: 'approved' },
        OR: [{ reviewDecision: null }, { reviewDecision: { not: 'approved' } }],
      },
      data: {
        originalValue: field.originalValue ?? field.value,
        reviewStatus: 'approved',
        reviewDecision: 'approved',
        reviewedBy: user.id,
        reviewedByName: user.fullName,
        reviewedAt: now,
        correctionReason: trimmedComments || null,
        status: field.value === null ? 'missing' : 'validated',
        confidence: field.value === null ? field.confidence : Math.max(field.confidence, 95),
        suggestedValue: null,
        note: cleanDbText(
          field.note && !/^approved by /i.test(field.note)
            ? trimmedComments
              ? `${field.note} Approved by ${user.fullName}: ${trimmedComments}`
              : `${field.note} Approved by ${user.fullName}.`
            : trimmedComments
              ? `Approved by ${user.fullName}: ${trimmedComments}`
              : `Approved by ${user.fullName}.`,
        ),
      },
    });
    if (updated.count === 0) {
      throw conflict(`Field "${field.label}" has already been approved.`);
    }
    await tx.reviewRecord.create({
      data: {
        documentId,
        reviewerId: user.id,
        fieldKey: field.fieldKey,
        decision: 'approved',
        comments: trimmedComments || `Approved extracted value for ${field.label}.`,
        previousValue: cleanDbText(field.value),
        newValue: cleanDbText(field.value),
      },
    });
    const idType = extraction.fields.find((f) => f.fieldKey === 'id_type')?.value ?? null;
    const approveMaskCtx: MaskContext = {
      documentType: document.documentType,
      documentName: document.name,
      idType,
    };
    const maskedFieldVal = maskSensitiveFieldValue(
      field.fieldKey,
      field.value,
      document.documentType,
      approveMaskCtx,
    );
    await recordActivity(tx, {
      userId: user.id,
      documentId,
      kind: 'review',
      action: 'review.field_approved',
      title: 'Field approved',
      detail: `${field.label} ("${maskedFieldVal ?? '—'}") approved by ${user.fullName}.`,
      metadata: { documentName: document.name, fieldKey: field.fieldKey, reviewerId: user.id },
      readAt: now,
      dismissedAt: now,
    });
  });

  const { extraction: revalidated } = await revalidateForReview(user.id, documentId, extraction.id, threshold);
  const unresolvedCount = revalidated.fields.filter((f) => f.reviewStatus === 'pending').length;
  const hardErrorsCount = revalidated.fields.filter((f) => f.status === 'error' || f.status === 'missing').length;

  let finalization = null;
  if (unresolvedCount === 0 && !document.classificationNeedsReview && !document.imageQualityNeedsReview) {
    finalization = await runFinalVerification(user, documentId);
  } else {
    await prisma.document.update({
      where: { id: documentId },
      data: {
        status: 'requires_review',
        workflowState: hardErrorsCount > 0 ? 'VERIFICATION_FAILED' : 'PENDING_REVIEW',
      },
    });
  }

  const latestDoc = await prisma.document.findUniqueOrThrow({ where: { id: documentId } });
  const latestField = revalidated.fields.find((f) => f.fieldKey === fieldKey)!;

  return {
    documentId,
    fieldKey,
    reviewStatus: latestField.reviewStatus,
    fieldStatus: latestField.status,
    unresolvedCount,
    documentStatus: latestDoc.status,
    workflowState: latestDoc.workflowState,
    verification: latestDoc.verification,
    finalized: Boolean(finalization?.finalized),
    finalization,
  };
}

export async function correctFieldReview(
  user: AuthUser,
  documentId: string,
  fieldKey: string,
  value: string | null,
  reason: string,
) {
  const { document, extraction } = await getLatestExtractionForOwnedDoc(user.id, documentId);
  if (!extraction) throw notFound('This document has no extraction result yet.');
  if (document.workflowState === 'REJECTED') {
    throw conflict('Rejected documents cannot be corrected.');
  }
  const field = extraction.fields.find((f) => f.fieldKey === fieldKey);
  if (!field) throw notFound('Extracted field not found.');

  const cleanReason = cleanDbString(reason.trim());
  if (!cleanReason) {
    throw badRequest('Provide a correction reason explaining this change.');
  }
  const cleanedValue = cleanDbText(value);
  const finalValue = cleanedValue === null ? null : cleanedValue.trim() === '' ? null : cleanedValue.trim();
  const idType = extraction.fields.find((f) => f.fieldKey === 'id_type')?.value ?? null;
  const correctMaskCtx: MaskContext = {
    documentType: document.documentType,
    documentName: document.name,
    idType,
  };
  const isSensitive = isSensitiveIdentifierField(field.fieldKey, document.documentType, correctMaskCtx);
  const maskedPrev = maskSensitiveFieldValue(field.fieldKey, field.value, document.documentType, correctMaskCtx);
  if (isSensitive && finalValue !== null && (finalValue === maskedPrev || isAlreadyMasked(finalValue))) {
    throw badRequest('Enter the unmasked replacement value instead of the masked display placeholder.');
  }
  const originalAiValue = field.originalValue ?? field.value;
  const maskedOriginal = maskSensitiveFieldValue(field.fieldKey, originalAiValue, document.documentType, correctMaskCtx);
  const maskedNew = maskSensitiveFieldValue(field.fieldKey, finalValue, document.documentType, correctMaskCtx);
  const now = new Date();
  const threshold = await getThreshold(user.id);

  await prisma.$transaction(async (tx) => {
    await tx.extractedField.update({
      where: { id: field.id },
      data: {
        value: finalValue,
        originalValue: originalAiValue,
        reviewStatus: 'corrected',
        reviewDecision: 'corrected',
        reviewedBy: user.id,
        reviewedByName: user.fullName,
        reviewedAt: now,
        correctionReason: cleanReason,
        correctedBy: user.fullName,
        correctedAt: now,
        status: 'validated',
        confidence: 100,
        suggestedValue: null,
        note: cleanDbText(`Corrected by ${user.fullName}: ${cleanReason}`),
      },
    });
    await tx.reviewRecord.create({
      data: {
        documentId,
        reviewerId: user.id,
        fieldKey: field.fieldKey,
        decision: 'corrected',
        comments: cleanReason,
        previousValue: cleanDbText(field.value),
        newValue: finalValue,
      },
    });
    await recordActivity(tx, {
      userId: user.id,
      documentId,
      kind: 'review',
      action: 'field.corrected',
      title: 'Extracted field corrected',
      detail: `${field.label} changed from "${maskedPrev ?? '—'}" to "${maskedNew ?? '—'}" by ${user.fullName} (${maskSensitiveText(cleanReason, correctMaskCtx)}).`,
      metadata: {
        documentName: document.name,
        fieldKey: field.fieldKey,
        originalValue: maskedOriginal,
        previousValue: maskedPrev,
        newValue: maskedNew,
        reason: maskSensitiveText(cleanReason, correctMaskCtx),
      },
    });
  });

  const { extraction: revalidated } = await revalidateForReview(user.id, documentId, extraction.id, threshold);
  const unresolvedCount = revalidated.fields.filter((f) => f.reviewStatus === 'pending').length;

  let finalization = null;
  if (unresolvedCount === 0 && !document.classificationNeedsReview && !document.imageQualityNeedsReview) {
    finalization = await runFinalVerification(user, documentId);
  } else {
    await prisma.document.update({
      where: { id: documentId },
      data: { status: 'requires_review', workflowState: 'PENDING_REVIEW' },
    });
  }

  const latestDoc = await prisma.document.findUniqueOrThrow({ where: { id: documentId } });
  const latestField = revalidated.fields.find((f) => f.fieldKey === fieldKey)!;

  return {
    documentId,
    fieldKey,
    originalValue: maskedOriginal,
    value: maskSensitiveFieldValue(fieldKey, latestField.value, document.documentType, correctMaskCtx),
    reviewStatus: latestField.reviewStatus,
    fieldStatus: latestField.status,
    unresolvedCount,
    documentStatus: latestDoc.status,
    workflowState: latestDoc.workflowState,
    verification: latestDoc.verification,
    finalized: Boolean(finalization?.finalized),
    finalization,
  };
}

export async function submitReview(
  user: AuthUser,
  documentId: string,
  decision: 'approved' | 'rejected',
  comments: string,
) {
  const { document, extraction } = await getLatestExtractionForOwnedDoc(user.id, documentId);
  if (document.status !== 'requires_review' && document.workflowState !== 'PENDING_REVIEW' && document.workflowState !== 'VERIFICATION_FAILED') {
    throw conflict('This document is not waiting for human review.');
  }

  const finalComments = cleanDbString(
    comments.trim() ||
      (decision === 'approved' ? 'Flagged fields verified against source evidence.' : 'Rejected by reviewer.'),
  );
  const now = new Date();

  if (decision === 'rejected') {
    const record = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "Document" WHERE "id" = ${documentId} FOR UPDATE`;
      const freshDoc = await tx.document.findUniqueOrThrow({ where: { id: documentId } });
      if (freshDoc.workflowState === 'REJECTED') {
        throw conflict('This document has already been rejected.');
      }
      if (freshDoc.workflowState === 'APPROVED') {
        throw conflict('Approved documents cannot be rejected.');
      }
      const created = await tx.reviewRecord.create({
        data: { documentId, reviewerId: user.id, decision: 'rejected', comments: finalComments },
      });
      await tx.document.update({
        where: { id: documentId },
        data: {
          status: 'failed',
          verification: 'failed',
          workflowState: 'REJECTED',
          verificationDecision: 'rejected',
          verificationReason: finalComments,
          approvedBy: null,
          approvedAt: null,
          finalVerifiedAt: null,
        },
      });
      await tx.reviewCase.updateMany({
        where: { activeDocumentId: documentId },
        data: {
          status: 'rejected',
          activeDocumentId: null,
          reviewerId: user.id,
          reviewedAt: now,
          comments: finalComments,
        },
      });
      await dismissPendingReviewNotifications(tx, user.id, documentId, now);
      await recordActivity(tx, {
        userId: user.id,
        documentId,
        kind: 'review',
        action: 'review.rejected',
        title: 'Document rejected',
        detail: `${user.fullName} rejected the document. ${finalComments}`,
        metadata: { documentName: document.name, decision: 'rejected', comments: finalComments },
        readAt: now,
        dismissedAt: now,
      });
      return created;
    });

    await updateLatestJobVerificationStage(documentId, user.id, {
      status: 'failed',
      output: { workflowState: 'REJECTED', finalApprovalSealed: false, auditType: 'review_rejected' },
      messages: [{ level: 'error', text: `Document rejected by ${user.fullName}: ${finalComments}` }],
    });

    return {
      documentId,
      decision: 'rejected' as const,
      comments: record.comments,
      reviewer: user.fullName,
      decidedAt: record.createdAt.toISOString(),
      documentStatus: 'failed',
      workflowState: 'REJECTED',
      verification: 'failed',
    };
  }

  // Document-level approval: revalidate deterministically using current document-specific rules
  // BEFORE writing any approval record, and block if required fields are missing or validation fails.
  const threshold = await getThreshold(user.id);
  let activeExtraction = extraction;
  if (extraction) {
    const { extraction: refreshedExtraction } = await revalidateForReview(
      user.id,
      documentId,
      extraction.id,
      threshold,
    );
    activeExtraction = refreshedExtraction;
    const schemaDefs = new Map(schemaFor(document.documentType).map((d) => [d.key, d]));
    const docContext: DocumentContextMeta = {
      name: document.name,
      classificationReason: document.classificationReason,
      textContent: document.textContent,
      summary: refreshedExtraction.summary,
      fields: refreshedExtraction.fields.map((f) => ({ key: f.fieldKey, value: f.value })),
    };
    const blockingLabels: string[] = [];
    for (const f of refreshedExtraction.fields) {
      const def = schemaDefs.get(f.fieldKey);
      const isRequired = def ? isFieldRequiredForDocument(document.documentType, def, docContext) : false;
      const isMissing = f.status === 'missing' || (isRequired && (!f.value || !f.value.trim()));
      const isInvalid = f.status === 'error';
      if (isMissing) {
        blockingLabels.push(`${f.label} (missing)`);
      } else if (isInvalid) {
        blockingLabels.push(`${f.label} (invalid)`);
      }
    }
    if (document.classificationNeedsReview) {
      blockingLabels.push('Document category (needs confirmation)');
    }
    if (blockingLabels.length > 0) {
      const reason = `Cannot accept document because mandatory validation failed: ${blockingLabels.join(', ')}. Reject this document or re-upload a clearer copy.`;
      await prisma.reviewCase.updateMany({
        where: { activeDocumentId: documentId },
        data: { status: 'open', reason: cleanDbString(reason) },
      });
      await prisma.document.update({
        where: { id: documentId },
        data: {
          status: 'requires_review',
          workflowState: 'VERIFICATION_FAILED',
          verification: 'mismatch',
          verificationDecision: 'human_review_required',
          verificationReason: cleanDbText(reason),
          approvedBy: null,
          approvedAt: null,
          finalVerifiedAt: null,
        },
      });
      throw conflict(reason);
    }
  }

  const record = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "Document" WHERE "id" = ${documentId} FOR UPDATE`;
    const freshDoc = await tx.document.findUniqueOrThrow({ where: { id: documentId } });
    if (freshDoc.workflowState === 'APPROVED') {
      throw conflict('This document has already been approved.');
    }
    if (freshDoc.workflowState === 'REJECTED') {
      throw conflict('Rejected documents cannot be approved.');
    }
    if (
      freshDoc.status !== 'requires_review' &&
      freshDoc.workflowState !== 'PENDING_REVIEW' &&
      freshDoc.workflowState !== 'VERIFICATION_FAILED'
    ) {
      throw conflict('This document is not waiting for human review.');
    }
    // Re-check inside lock so concurrent edits/extractions cannot bypass mandatory checks.
    if (activeExtraction) {
      const lockedFields = await tx.extractedField.findMany({ where: { extractionId: activeExtraction.id } });
      const schemaDefs = new Map(schemaFor(freshDoc.documentType).map((d) => [d.key, d]));
      const lockedContext: DocumentContextMeta = {
        name: freshDoc.name,
        classificationReason: freshDoc.classificationReason,
        textContent: freshDoc.textContent,
        summary: activeExtraction.summary,
        fields: lockedFields.map((f) => ({ key: f.fieldKey, value: f.value })),
      };
      const lockedBlockers = lockedFields.filter((f) => {
        const def = schemaDefs.get(f.fieldKey);
        const isRequired = def ? isFieldRequiredForDocument(freshDoc.documentType, def, lockedContext) : false;
        return f.status === 'missing' || f.status === 'error' || (isRequired && (!f.value || !f.value.trim()));
      });
      if (lockedBlockers.length > 0) {
        throw conflict(
          `Cannot accept document because mandatory validation failed: ${lockedBlockers.map((f) => f.label).join(', ')}.`,
        );
      }
    }
    if (freshDoc.imageQualityNeedsReview) {
      await tx.document.update({
        where: { id: documentId },
        data: { imageQualityNeedsReview: false },
      });
    }
    const existingDocApproval = await tx.reviewRecord.findFirst({
      where: { documentId, fieldKey: null, decision: 'approved' },
      orderBy: { createdAt: 'desc' },
    });
    const remainingPending = extraction
      ? await tx.extractedField.count({ where: { extractionId: extraction.id, reviewStatus: 'pending' } })
      : 0;
    if (
      existingDocApproval &&
      (remainingPending === 0 || freshDoc.workflowState === 'VERIFICATION_FAILED')
    ) {
      throw conflict('This document has already been accepted.');
    }
    const txPendingFields = extraction
      ? await tx.extractedField.findMany({ where: { extractionId: extraction.id, reviewStatus: 'pending' } })
      : [];
    const warningRows = extraction
      ? await tx.validationResult.findMany({
          where: { extractionId: extraction.id, passed: false, severity: 'warning' },
          select: { rule: true, fieldKey: true, message: true },
        })
      : [];
    const acceptedWarnings = warningRows.map((w) => ({
      rule: w.rule,
      fieldKey: w.fieldKey,
      category: 'optional_inconsistency' as const,
      message: w.message,
    }));
    const warningNote =
      acceptedWarnings.length > 0
        ? ` Accepted with non-blocking warning${acceptedWarnings.length === 1 ? '' : 's'}: ${acceptedWarnings.map((w) => w.message).join(' ')}`
        : '';
    const recordComments = finalComments;
    const created = await tx.reviewRecord.create({
      data: { documentId, reviewerId: user.id, decision: 'approved', comments: recordComments },
    });
    for (const field of txPendingFields) {
      const value = field.value ?? field.suggestedValue ?? null;
      await tx.extractedField.update({
        where: { id: field.id },
        data: {
          originalValue: field.originalValue ?? field.value,
          value,
          reviewStatus: 'approved',
          reviewDecision: 'approved',
          reviewedBy: user.id,
          reviewedByName: user.fullName,
          reviewedAt: now,
          correctionReason: finalComments,
          status: value === null ? 'missing' : 'validated',
          confidence: value === null ? field.confidence : Math.max(field.confidence, 95),
          suggestedValue: null,
          note: cleanDbText(field.note ? `${field.note} Approved by ${user.fullName}.` : `Approved by ${user.fullName}.`),
        },
      });
    }
    await recordActivity(tx, {
      userId: user.id,
      documentId,
      kind: 'validation',
      action: 'review.approved',
      title: 'Review approved',
      detail: `${user.fullName} approved flagged fields against source evidence.${warningNote}`,
      metadata: {
        documentName: document.name,
        decision: 'approved',
        comments: recordComments,
        ...(acceptedWarnings.length > 0 ? { acceptedWarnings } : {}),
      },
      readAt: now,
      dismissedAt: now,
    });
    return created;
  });

  if (extraction) {
    const { extraction: revalidated } = await revalidateForReview(user.id, documentId, extraction.id, threshold);
    const unresolvedCount = revalidated.fields.filter((f) => f.reviewStatus === 'pending').length;
    const hardErrorsCount = revalidated.fields.filter((f) => f.status === 'error' || f.status === 'missing').length;

    if (unresolvedCount > 0 || hardErrorsCount > 0 || document.classificationNeedsReview) {
      const nextWorkflowState = hardErrorsCount > 0 ? 'VERIFICATION_FAILED' : 'PENDING_REVIEW';
      const nextVerification = hardErrorsCount > 0 ? 'mismatch' : document.verification;
      await prisma.document.update({
        where: { id: documentId },
        data: {
          status: 'requires_review',
          workflowState: nextWorkflowState,
          verification: nextVerification,
          verificationDecision: 'human_review_required',
          verificationReason:
            hardErrorsCount > 0
              ? `${hardErrorsCount} required or invalid field${hardErrorsCount === 1 ? '' : 's'} remain unresolved.`
              : document.verificationReason,
          finalVerifiedAt: null,
          approvedAt: null,
          approvedBy: null,
        },
      });
      await prisma.reviewCase.updateMany({
        where: { activeDocumentId: documentId },
        data: {
          status: 'open',
          reason:
            hardErrorsCount > 0
              ? `${hardErrorsCount} required or invalid field${hardErrorsCount === 1 ? '' : 's'} remain unresolved.`
              : document.verificationReason ?? 'Requires human verification.',
        },
      });
      return {
        documentId,
        decision: 'approved' as const,
        comments: record.comments,
        reviewer: user.fullName,
        decidedAt: record.createdAt.toISOString(),
        documentStatus: 'requires_review',
        workflowState: nextWorkflowState,
        verification: nextVerification,
        finalized: false,
      };
    }

    const verification = await runFinalVerification(user, documentId);
    return {
      documentId,
      decision: 'approved' as const,
      comments: record.comments,
      reviewer: user.fullName,
      decidedAt: record.createdAt.toISOString(),
      documentStatus: verification.documentStatus,
      workflowState: verification.workflowState,
      verification: verification.verification,
      finalized: verification.finalized,
    };
  }

  return {
    documentId,
    decision: 'approved' as const,
    comments: record.comments,
    reviewer: user.fullName,
    decidedAt: record.createdAt.toISOString(),
    documentStatus: 'requires_review',
    workflowState: 'PENDING_REVIEW',
    verification: document.verification,
    finalized: false,
  };
}
