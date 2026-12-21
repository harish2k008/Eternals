import { Prisma, type ExtractionResult, type ExtractedField } from '@prisma/client';
import { prisma } from '../config/prisma.js';
import { defaultSettings, mergeSettings, type AppSettingsShape } from '../config/defaultSettings.js';
import { recordActivity } from '../utils/activity.js';
import { notFound } from '../utils/errors.js';
import { serializeField, mapFieldStatus } from '../utils/serialize.js';
import { validateFields, type RawFieldInput } from './validation.service.js';
import { cleanDbText } from '../utils/textSanitize.js';
import type { AuthUser } from '../types/index.js';

type ExtractionWithFields = ExtractionResult & { fields: ExtractedField[] };

export function serializeExtraction(extraction: ExtractionWithFields) {
  const fields = [...extraction.fields]
    .sort((a, b) => a.orderIndex - b.orderIndex)
    .map((field) => serializeField(field));
  const groupNames: string[] = [];
  for (const field of fields) {
    if (!groupNames.includes(field.group)) groupNames.push(field.group);
  }
  const groups = groupNames.map((name) => ({
    name,
    fields: fields.filter((field) => field.group === name),
  }));
  return {
    ready: true,
    extractionId: extraction.id,
    version: extraction.version,
    documentType: extraction.documentType,
    model: extraction.model,
    summary: extraction.summary,
    createdAt: extraction.createdAt.toISOString(),
    fields,
    groups,
    flaggedCount: fields.filter(
      (field) => field.status === 'warning' || field.status === 'error' || field.status === 'missing',
    ).length,
    averageConfidence: Math.round(extraction.averageConfidence * 10) / 10,
    missingFields: (extraction.missingFields as unknown as string[]) ?? [],
    suspiciousValues:
      (extraction.suspiciousValues as unknown as Array<{ field: string; issue: string }>) ?? [],
    textLength: extraction.textLength,
    rawOutput: extraction.rawOutput ?? null,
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
    createdAt: null,
    fields: [],
    groups: [],
    flaggedCount: 0,
    averageConfidence: 0,
    missingFields: [],
    suspiciousValues: [],
    textLength: 0,
    rawOutput: null,
  };
}

export async function getLatestExtractionRecord(userId: string, documentId: string) {
  const document = await prisma.document.findFirst({
    where: { id: documentId, userId },
    select: { id: true, name: true },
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
  if (!extraction) {
    return { documentId: document.id, documentName: document.name, ...emptyExtraction() };
  }
  return {
    documentId: document.id,
    documentName: document.name,
    ...serializeExtraction(extraction),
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
  const outcome = validateFields({
    documentType: extraction.documentType,
    fields: rawFields,
    suspiciousValues,
    confidenceThreshold: settings.processing.confidenceThreshold,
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
      data: { flaggedCount: outcome.flaggedCount, averageConfidence: outcome.averageConfidence },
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
  const { extraction } = await getLatestExtractionRecord(user.id, documentId);
  if (!extraction) throw notFound('This document has no extraction result yet.');
  const field = extraction.fields.find((item) => item.fieldKey === fieldId);
  if (!field) throw notFound('Extracted field not found.');

  const cleaned = cleanDbText(value);
  const trimmed = cleaned === null ? null : cleaned.trim();
  const originalAiValue = field.originalValue ?? field.value;
  const now = new Date();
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
      detail: `${field.label} changed from "${field.value ?? '—'}" to "${trimmed ?? '—'}" by ${user.fullName}.`,
      metadata: {
        field: field.fieldKey,
        originalValue: originalAiValue,
        previousValue: field.value,
        newValue: trimmed,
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
    extraction: serializeExtraction(withFields),
    documentStatus: document.status,
    verification: document.verification,
  };
}

export async function runValidation(user: AuthUser, documentId: string) {
  const { extraction } = await getLatestExtractionRecord(user.id, documentId);
  if (!extraction) throw notFound('This document has no extraction result to validate.');
  const revalidated = await revalidateExtraction(user.id, documentId, extraction);
  const withFields = await prisma.extractionResult.findUniqueOrThrow({
    where: { id: revalidated.extraction.id },
    include: { fields: { orderBy: { orderIndex: 'asc' } } },
  });
  return {
    extraction: serializeExtraction(withFields),
    validation: {
      verification: revalidated.outcome.verification,
      flaggedCount: revalidated.outcome.flaggedCount,
      errorsCount: revalidated.outcome.errorsCount,
      warningsCount: revalidated.outcome.warningsCount,
      results: revalidated.outcome.results,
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
      passed: row.passed,
      message: row.message,
      createdAt: row.createdAt.toISOString(),
    })),
    fields: extraction.fields.map((field) => ({
      id: field.fieldKey,
      label: field.label,
      value: field.value,
      status: mapFieldStatus(field.status),
      confidence: field.confidence,
      note: field.note,
      suggestedValue: field.suggestedValue,
      correctedBy: field.correctedBy,
    })),
  };
}

export type { Prisma };
