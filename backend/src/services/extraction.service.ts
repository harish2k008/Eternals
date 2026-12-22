import { Prisma, type ExtractionResult, type ExtractedField } from '@prisma/client';
import { prisma } from '../config/prisma.js';
import { defaultSettings, mergeSettings, type AppSettingsShape } from '../config/defaultSettings.js';
import { recordActivity } from '../utils/activity.js';
import { notFound } from '../utils/errors.js';
import { serializeField, mapFieldStatus } from '../utils/serialize.js';
import {
  isAlreadyMasked,
  isSensitiveIdentifierField,
  maskSensitiveFieldValue,
  maskSensitiveText,
  sanitizeLogMeta,
  type MaskContext,
} from '../utils/masking.js';
import { classifyValidationResult, validateFields, type RawFieldInput } from './validation.service.js';
import { cleanDbText } from '../utils/textSanitize.js';
import type { AuthUser, InvoiceLineItem, MathValidationReport } from '../types/index.js';

type ExtractionWithFields = ExtractionResult & { fields: ExtractedField[] };

export function serializeExtraction(extraction: ExtractionWithFields, documentName?: string | null) {
  const idType =
    extraction.fields.find((f) => f.fieldKey === 'id_type')?.value ?? null;
  const maskCtx: MaskContext = {
    documentType: extraction.documentType,
    documentName: documentName ?? null,
    idType,
  };
  const fields = [...extraction.fields]
    .sort((a, b) => a.orderIndex - b.orderIndex)
    .map((field) => serializeField(field, maskCtx));
  const groupNames: string[] = [];
  for (const field of fields) {
    if (!groupNames.includes(field.group)) groupNames.push(field.group);
  }
  const groups = groupNames.map((name) => ({
    name,
    fields: fields.filter((field) => field.group === name),
  }));
  const rawObj =
    extraction.rawOutput && typeof extraction.rawOutput === 'object'
      ? (extraction.rawOutput as {
          containsHandwriting?: boolean;
          handwritingUncertainty?: Array<{ excerpt: string; reason: string }>;
          hasUnreadableMarkers?: boolean;
        })
      : null;
  const rawText = extraction.rawText ? maskSensitiveText(extraction.rawText, maskCtx) : null;
  const hasUnreadableMarkers = Boolean(
    rawObj?.hasUnreadableMarkers || (extraction.rawText && /\[(?:unclear|unreadable)\]/i.test(extraction.rawText)),
  );
  const handwritingUncertainty = Array.isArray(rawObj?.handwritingUncertainty)
    ? rawObj.handwritingUncertainty.map((u) => ({
        excerpt: maskSensitiveText(u.excerpt, maskCtx),
        reason: maskSensitiveText(u.reason, maskCtx),
      }))
    : [];
  const containsHandwriting = Boolean(rawObj?.containsHandwriting);
  const suspiciousValues = (
    (extraction.suspiciousValues as unknown as Array<{ field: string; issue: string }>) ?? []
  ).map((item) => ({
    field: item.field,
    issue: maskSensitiveText(item.issue, maskCtx),
  }));

  return {
    ready: true,
    extractionId: extraction.id,
    version: extraction.version,
    documentType: extraction.documentType,
    model: extraction.model,
    summary: extraction.summary ? maskSensitiveText(extraction.summary, maskCtx) : null,
    rawText,
    containsHandwriting,
    handwritingUncertainty,
    hasUnreadableMarkers,
    createdAt: extraction.createdAt.toISOString(),
    fields,
    groups,
    flaggedCount: fields.filter(
      (field) => field.status === 'warning' || field.status === 'error' || field.status === 'missing',
    ).length,
    averageConfidence: Math.round(extraction.averageConfidence * 10) / 10,
    missingFields: (extraction.missingFields as unknown as string[]) ?? [],
    suspiciousValues,
    lineItems: Array.isArray(extraction.lineItems)
      ? (extraction.lineItems as unknown as InvoiceLineItem[])
      : [],
    mathValidation: (extraction.mathValidation as unknown as MathValidationReport | null) ?? null,
    textLength: extraction.textLength,
    rawOutput: extraction.rawOutput ? sanitizeLogMeta(extraction.rawOutput) : null,
  };
}

export type SerializedExtraction = ReturnType<typeof serializeExtraction>;

export function emptyExtraction() {
  return {
    ready: false,
    extractionId: null,
    version: 0,
    documentType: null,
    model: null,
    summary: null,
    rawText: null,
    containsHandwriting: false,
    handwritingUncertainty: [],
    hasUnreadableMarkers: false,
    createdAt: null,
    fields: [],
    groups: [],
    flaggedCount: 0,
    averageConfidence: 0,
    missingFields: [],
    suspiciousValues: [],
    lineItems: [],
    mathValidation: null,
    textLength: 0,
    rawOutput: null,
  };
}

export async function getLatestExtractionRecord(userId: string, documentId: string) {
  const document = await prisma.document.findFirst({
    where: { id: documentId, userId },
    select: {
      id: true,
      name: true,
      workflowState: true,
      verification: true,
      status: true,
      humanReviewRequired: true,
      approvedAt: true,
      finalVerifiedAt: true,
      imageQualityScore: true,
      imageQualityStatus: true,
      imageQualityIssues: true,
      imageQualityNeedsReview: true,
      sensitivityLevel: true,
      verificationDecision: true,
      verificationReason: true,
    },
  });
  if (!document) throw notFound('Document not found');
  const extraction = await prisma.extractionResult.findFirst({
    where: { documentId },
    orderBy: { version: 'desc' },
    include: { fields: { orderBy: { orderIndex: 'asc' } } },
  });
  return { document, extraction };
}

export async function getExtraction(userId: string, documentId: string) {
  const { document, extraction } = await getLatestExtractionRecord(userId, documentId);
  const docMeta = {
    workflowState: document.workflowState,
    verification: document.verification,
    documentStatus: document.status,
    humanReviewRequired: document.humanReviewRequired,
    approvedAt: document.approvedAt?.toISOString() ?? null,
    finalVerifiedAt: document.finalVerifiedAt?.toISOString() ?? null,
    imageQualityScore: document.imageQualityScore,
    imageQualityStatus: document.imageQualityStatus,
    imageQualityIssues: Array.isArray(document.imageQualityIssues) ? document.imageQualityIssues : null,
    imageQualityNeedsReview: document.imageQualityNeedsReview,
    sensitivityLevel: document.sensitivityLevel,
    verificationDecision: document.verificationDecision,
    verificationReason: document.verificationReason
      ? maskSensitiveText(document.verificationReason, {
          documentType: extraction?.documentType,
          documentName: document.name,
        })
      : null,
  };
  if (!extraction) {
    return { documentId: document.id, documentName: document.name, ...docMeta, ...emptyExtraction() };
  }
  return {
    documentId: document.id,
    documentName: document.name,
    ...docMeta,
    ...serializeExtraction(extraction, document.name),
  };
}

export async function getExtractionHistory(userId: string, documentId: string) {
  const { document } = await getLatestExtractionRecord(userId, documentId);
  const extractions = await prisma.extractionResult.findMany({
    where: { documentId: document.id },
    orderBy: { version: 'desc' },
    select: {
      id: true,
      version: true,
      documentType: true,
      model: true,
      averageConfidence: true,
      flaggedCount: true,
      createdAt: true,
    },
  });
  return {
    documentId: document.id,
    versions: extractions.map((item) => ({
      ...item,
      createdAt: item.createdAt.toISOString(),
    })),
  };
}

async function loadSettings(userId: string): Promise<AppSettingsShape> {
  const [stored, user] = await Promise.all([
    prisma.applicationSettings.findUnique({ where: { userId } }),
    prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { fullName: true, email: true, role: true } }),
  ]);
  const base = defaultSettings(user);
  return stored ? mergeSettings(base, stored.data as Partial<AppSettingsShape>) : base;
}

/**
 * Re-run deterministic validation against the current stored field values and persist the result.
 * Used by field corrections, manual validation runs and review approvals.
 */
async function revalidateExtraction(userId: string, documentId: string, extraction: ExtractionWithFields, actor?: string) {
  const document = await prisma.document.findFirstOrThrow({ where: { id: documentId, userId } });
  const settings = await loadSettings(userId);
  const suspiciousValues = (extraction.suspiciousValues as unknown as Array<{ field: string; issue: string }>) ?? [];
  const rawFields: RawFieldInput[] = extraction.fields.map((field) => ({
    key: field.fieldKey,
    value: field.value,
    confidence: field.correctedAt ? 100 : field.confidence,
    evidence: field.evidence,
    page: field.page,
  }));
  const lineItems = Array.isArray(extraction.lineItems)
    ? (extraction.lineItems as unknown as InvoiceLineItem[])
    : [];
  const approvedSensitiveKeys = new Set(
    extraction.fields
      .filter((f) => f.reviewStatus === 'approved' || f.reviewStatus === 'corrected')
      .map((f) => f.fieldKey),
  );
  const outcome = validateFields({
    documentType: extraction.documentType,
    fields: rawFields,
    lineItems,
    suspiciousValues,
    confidenceThreshold: settings.processing.confidenceThreshold,
    requireSensitiveApproval: settings.processing.requireSensitiveApproval,
    approvedSensitiveKeys,
  });

  await prisma.$transaction(async (tx) => {
    await tx.validationResult.deleteMany({ where: { extractionId: extraction.id } });
    if (outcome.results.length > 0) {
      await tx.validationResult.createMany({
        data: outcome.results.map((result) => ({
          documentId,
          extractionId: extraction.id,
          rule: result.rule,
          fieldKey: result.fieldKey,
          severity: result.severity,
          passed: result.passed,
          message: result.message,
        })),
      });
    }
    for (const draft of outcome.fields) {
      const existing = extraction.fields.find((field) => field.fieldKey === draft.fieldKey);
      if (!existing) continue;
      // Keep the reviewer's correction note on fields that were corrected manually and are still valid.
      const corrected = Boolean(existing.correctedAt);
      const status = corrected && draft.status !== 'error' && draft.status !== 'missing' ? 'validated' : draft.status;
      // Preserve an earlier confirmed note on corrected fields.
      const note =
        corrected && draft.note === null
          ? existing.note
          : draft.note ?? (corrected ? existing.note : null);
      await tx.extractedField.update({
        where: { id: existing.id },
        data: {
          status,
          suggestedValue: corrected ? null : draft.suggestedValue,
          note,
        },
      });
    }
    await tx.extractionResult.update({
      where: { id: extraction.id },
      data: {
        flaggedCount: outcome.flaggedCount,
        averageConfidence: outcome.averageConfidence,
        mathValidation: outcome.mathValidation
          ? (outcome.mathValidation as unknown as Prisma.InputJsonValue)
          : undefined,
      },
    });
    await tx.document.update({
      where: { id: documentId },
      data: {
        status: outcome.documentStatus,
        verification: outcome.verification,
        workflowState: outcome.documentStatus === 'completed' ? 'APPROVED' : 'PENDING_REVIEW',
        ...(outcome.documentStatus === 'completed'
          ? { finalVerifiedAt: new Date() }
          : { finalVerifiedAt: null, approvedAt: null, approvedBy: null }),
        confidence: outcome.averageConfidence,
      },
    });
    if (actor) {
      await tx.auditLog.create({
        data: {
          userId,
          documentId,
          action: 'validation.rerun',
          title: 'Validation re-run',
          detail: `Validation triggered by ${actor}: ${outcome.flaggedCount} flagged field(s).`,
        },
      });
    }
  });

  const refreshed = await prisma.extractionResult.findUniqueOrThrow({
    where: { id: extraction.id },
    include: { fields: { orderBy: { orderIndex: 'asc' } } },
  });
  return { extraction: refreshed, outcome, document };
}

export async function patchExtractionField(
  user: AuthUser,
  documentId: string,
  fieldId: string,
  value: string | null,
) {
  const { document: docMeta, extraction } = await getLatestExtractionRecord(user.id, documentId);
  if (!extraction) throw notFound('This document has no extraction result yet.');
  const field = extraction.fields.find((item) => item.fieldKey === fieldId);
  if (!field) throw notFound('Extracted field not found.');

  const idType = extraction.fields.find((f) => f.fieldKey === 'id_type')?.value ?? null;
  const maskCtx: MaskContext = {
    documentType: extraction.documentType,
    documentName: docMeta.name,
    idType,
  };
  const cleaned = cleanDbText(value);
  const trimmed = cleaned === null ? null : cleaned.trim();
  const isSensitive = isSensitiveIdentifierField(field.fieldKey, extraction.documentType, maskCtx);
  const maskedExisting = maskSensitiveFieldValue(
    field.fieldKey,
    field.value,
    extraction.documentType,
    maskCtx,
  );
  // Protect original extracted value if the UI accidentally echoes back the masked display value.
  if (isSensitive && trimmed !== null && (trimmed === maskedExisting || isAlreadyMasked(trimmed))) {
    return {
      extraction: serializeExtraction(extraction, docMeta.name),
      documentStatus: docMeta.status,
      verification: docMeta.verification,
    };
  }
  const originalAiValue = field.originalValue ?? field.value;
  const now = new Date();
  const logOld = maskSensitiveFieldValue(field.fieldKey, field.value, extraction.documentType, maskCtx);
  const logNew = maskSensitiveFieldValue(field.fieldKey, trimmed, extraction.documentType, maskCtx);
  await prisma.$transaction(async (tx) => {
    await tx.extractedField.update({
      where: { id: field.id },
      data: {
        value: trimmed === '' ? null : trimmed,
        originalValue: originalAiValue,
        reviewStatus: 'corrected',
        reviewDecision: 'corrected',
        reviewedBy: user.id,
        reviewedByName: user.fullName,
        reviewedAt: now,
        status: 'validated',
        confidence: 100,
        suggestedValue: null,
        note: 'Corrected by reviewer.',
        correctedBy: user.fullName,
        correctedAt: now,
      },
    });
    await recordActivity(tx, {
      userId: user.id,
      documentId,
      kind: 'review',
      action: 'field.corrected',
      title: 'Extracted field corrected',
      detail: `${field.label} changed from "${logOld ?? '—'}" to "${logNew ?? '—'}" by ${user.fullName}.`,
      metadata: {
        field: field.fieldKey,
        originalValue: maskSensitiveFieldValue(field.fieldKey, originalAiValue, extraction.documentType, maskCtx),
        previousValue: logOld,
        newValue: logNew,
      },
    });
  });

  const { extraction: updated } = await getLatestExtractionRecord(user.id, documentId);
  if (!updated) throw notFound('Extraction not found');
  const revalidated = await revalidateExtraction(user.id, documentId, updated);
  const withFields = await prisma.extractionResult.findUniqueOrThrow({
    where: { id: revalidated.extraction.id },
    include: { fields: { orderBy: { orderIndex: 'asc' } } },
  });
  const document = await prisma.document.findUniqueOrThrow({ where: { id: documentId } });
  return {
    extraction: serializeExtraction(withFields, document.name),
    documentStatus: document.status,
    verification: document.verification,
  };
}

export async function runValidation(user: AuthUser, documentId: string) {
  const { document: docMeta, extraction } = await getLatestExtractionRecord(user.id, documentId);
  if (!extraction) throw notFound('This document has no extraction result to validate.');
  const revalidated = await revalidateExtraction(user.id, documentId, extraction);
  const withFields = await prisma.extractionResult.findUniqueOrThrow({
    where: { id: revalidated.extraction.id },
    include: { fields: { orderBy: { orderIndex: 'asc' } } },
  });
  const idType = withFields.fields.find((f) => f.fieldKey === 'id_type')?.value ?? null;
  const maskCtx: MaskContext = {
    documentType: withFields.documentType,
    documentName: docMeta.name,
    idType,
  };
  return {
    extraction: serializeExtraction(withFields, docMeta.name),
    validation: {
      verification: revalidated.outcome.verification,
      flaggedCount: revalidated.outcome.flaggedCount,
      errorsCount: revalidated.outcome.errorsCount,
      warningsCount: revalidated.outcome.warningsCount,
      mandatoryErrorsCount: revalidated.outcome.mandatoryErrorsCount,
      optionalInconsistenciesCount: revalidated.outcome.optionalInconsistenciesCount,
      informationalWarningsCount: revalidated.outcome.informationalWarningsCount,
      results: revalidated.outcome.results.map((r) => ({
        ...r,
        message: maskSensitiveText(r.message, maskCtx),
      })),
    },
    documentStatus: revalidated.document.status,
  };
}

export async function getValidation(userId: string, documentId: string) {
  const { extraction } = await getLatestExtractionRecord(userId, documentId);
  if (!extraction) {
    return {
      documentId,
      ready: false,
      verification: 'pending',
      results: [],
      fields: [],
    };
  }
  const [document, settings, results] = await Promise.all([
    prisma.document.findUniqueOrThrow({ where: { id: documentId } }),
    loadSettings(userId),
    prisma.validationResult.findMany({
      where: { extractionId: extraction.id },
      orderBy: [{ passed: 'asc' }, { createdAt: 'asc' }],
    }),
  ]);
  const idType = extraction.fields.find((f) => f.fieldKey === 'id_type')?.value ?? null;
  const maskCtx: MaskContext = {
    documentType: extraction.documentType,
    documentName: document.name,
    idType,
  };
  return {
    documentId,
    ready: true,
    extractionId: extraction.id,
    version: extraction.version,
    verification: document.verification,
    documentStatus: document.status,
    confidenceThreshold: settings.processing.confidenceThreshold,
    results: results.map((row) => ({
      id: row.id,
      rule: row.rule,
      fieldKey: row.fieldKey,
      severity: row.severity,
      category: classifyValidationResult(row.rule, row.severity, row.passed),
      passed: row.passed,
      message: maskSensitiveText(row.message, maskCtx),
      createdAt: row.createdAt.toISOString(),
    })),
    fields: extraction.fields.map((field) => ({
      id: field.fieldKey,
      label: field.label,
      value: maskSensitiveFieldValue(field.fieldKey, field.value, extraction.documentType, maskCtx),
      status: mapFieldStatus(field.status),
      confidence: field.confidence,
      note: field.note ? maskSensitiveText(field.note, maskCtx) : null,
      suggestedValue: field.suggestedValue
        ? maskSensitiveFieldValue(field.fieldKey, field.suggestedValue, extraction.documentType, maskCtx)
        : null,
      correctedBy: field.correctedBy,
    })),
  };
}

export type { Prisma };
