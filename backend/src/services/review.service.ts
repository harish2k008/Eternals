import { Prisma } from '@prisma/client';
import { prisma } from '../config/prisma.js';
import { defaultSettings, mergeSettings, type AppSettingsShape } from '../config/defaultSettings.js';
import { schemaFor } from '../config/extractionSchemas.js';
import { recordActivity } from '../utils/activity.js';
import { badRequest, conflict, notFound } from '../utils/errors.js';
import { cleanDbJson, cleanDbString, cleanDbText } from '../utils/textSanitize.js';
import { validateFields, type RawFieldInput } from './validation.service.js';
import type { AuthUser, StageState } from '../types/index.js';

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

async function getThreshold(userId: string): Promise<number> {
  const [stored, user] = await Promise.all([
    prisma.applicationSettings.findUnique({ where: { userId } }),
    prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { fullName: true, email: true, role: true } }),
  ]);
  const settings: AppSettingsShape = stored
    ? mergeSettings(defaultSettings(user), stored.data as Partial<AppSettingsShape>)
    : defaultSettings(user);
  return settings.processing.confidenceThreshold;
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
  const extraction = await prisma.extractionResult.findUniqueOrThrow({
    where: { id: extractionId },
    include: { fields: { orderBy: { orderIndex: 'asc' } } },
  });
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

  const outcome = validateFields({
    documentType: extraction.documentType,
    fields: rawFields,
    suspiciousValues: filteredSuspicious,
    confidenceThreshold,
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
      data: { flaggedCount, averageConfidence: outcome.averageConfidence },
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
          finalVerifiedAt: null,
          approvedAt: null,
          approvedBy: null,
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

  await prisma.$transaction(async (tx) => {
    await tx.document.update({
      where: { id: documentId },
      data: {
        status: 'completed',
        verification: 'passed',
        workflowState: 'APPROVED',
        approvedBy: user.id,
        approvedAt: now,
        finalVerifiedAt: now,
        confidence: outcome.averageConfidence,
      },
    });
    await tx.extractionResult.update({
      where: { id: refreshed.id },
      data: { flaggedCount: 0, averageConfidence: outcome.averageConfidence },
    });
    await recordActivity(tx, {
      userId: user.id,
      documentId,
      kind: 'validation',
      action: 'verification.sealed',
      title: 'Final verification sealed',
      detail: `All required reviews resolved by ${user.fullName}. Document passed final verification and is APPROVED.`,
      metadata: {
        documentName: document.name,
        workflowState: 'APPROVED',
        auditType: 'final_approval_seal',
        approvedBy: user.id,
      },
    });
  });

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
    },
    messages: [
      {
        level: 'info',
        text: `Final verification sealed after human review approval by ${user.fullName}. Audit trail recorded.`,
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
  };
}

export async function listReviewCases(user: AuthUser) {
  const threshold = await getThreshold(user.id);
  const documents = await prisma.document.findMany({
    where: {
      userId: user.id,
      OR: [{ status: 'requires_review' }, { workflowState: { in: ['PENDING_REVIEW', 'VERIFICATION_FAILED'] } }],
    },
    include: {
      extractions: {
        orderBy: { version: 'desc' },
        take: 1,
        include: { fields: { orderBy: { orderIndex: 'asc' } } },
      },
      audits: {
        orderBy: { createdAt: 'asc' },
        include: { user: { select: { fullName: true } } },
        take: 40,
      },
    },
    orderBy: { updatedAt: 'desc' },
  });

  const cases = documents.map((doc) => {
    const extraction = doc.extractions[0];
    const fields = extraction?.fields ?? [];
    const schemaDefs = new Map(schemaFor(doc.documentType).map((d) => [d.key, d]));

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
      const isRequired = Boolean(def?.required);
      const severity: Severity =
        field.status === 'error' || field.status === 'missing' || field.confidence < 82 ? 'High' : 'Medium';
      const issue = field.note ?? 'Extracted value needs reviewer confirmation.';
      const extractedValue = field.value ?? '—';
      const reasonForReview =
        field.status === 'missing'
          ? `Required field was not found in the document.`
          : field.status === 'error'
            ? issue
            : field.confidence < threshold
              ? `Confidence ${field.confidence.toFixed(1)}% is below the ${threshold}% auto-approval threshold.`
              : issue;
      const explanation = field.suggestedValue
        ? `The pipeline extracted "${extractedValue}" for ${field.label.toLowerCase()}, while reference checks suggest "${field.suggestedValue}". ${issue}`
        : `${reasonForReview} Review the source evidence on page ${field.page} and approve or correct the value.`;
      const evidence = [
        {
          label: 'Source document',
          documentName: doc.name,
          reference: `Page ${field.page} · Region ${field.regionId}`,
          snippet: field.evidence ?? `${field.label}: ${extractedValue}`,
        },
      ];
      if (field.suggestedValue) {
        evidence.push({
          label: 'Reference record',
          documentName: referenceRecordName(field.fieldKey, doc.vendor),
          reference: 'Matched field value',
          snippet: `${field.label}: ${field.suggestedValue}`,
        });
      } else {
        evidence.push({
          label: 'Extraction signal',
          documentName: `Gemini · ${extraction?.model ?? 'extraction model'}`,
          reference: `Auto-approval threshold ${threshold}%`,
          snippet: `Field confidence ${field.confidence.toFixed(1)}% · ${issue}`,
        });
      }
      return {
        id: `${doc.id}-${field.fieldKey}`,
        fieldId: field.fieldKey,
        fieldLabel: field.label,
        group: field.groupName,
        extractedValue,
        originalValue: field.originalValue ?? undefined,
        suggestedValue: field.suggestedValue ?? undefined,
        confidence: Math.round(field.confidence * 10) / 10,
        status: field.status,
        reviewStatus: field.reviewStatus,
        reviewDecision: field.reviewDecision ?? undefined,
        reviewedBy: field.reviewedBy ?? undefined,
        reviewedByName: field.reviewedByName ?? undefined,
        reviewedAt: field.reviewedAt?.toISOString() ?? undefined,
        correctionReason: field.correctionReason ?? undefined,
        isRequired,
        issue,
        reasonForReview,
        explanation,
        severity,
        page: field.page,
        regionId: field.regionId,
        evidence,
      };
    });

    const unresolvedCount = flags.filter((f) => f.reviewStatus === 'pending').length;
    const resolvedCount = flags.filter((f) => f.reviewStatus === 'approved' || f.reviewStatus === 'corrected').length;
    const priority: Severity = flags.some((flag) => flag.reviewStatus === 'pending' && flag.severity === 'High')
      ? 'High'
      : unresolvedCount > 0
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
        note: audit.detail,
      }));

    return {
      documentId: doc.id,
      workflowState: doc.workflowState,
      classificationNeedsReview: doc.classificationNeedsReview,
      priority,
      flags,
      totalFlaggedCount: flags.length,
      resolvedCount,
      unresolvedCount,
      canFinalizeApproval: unresolvedCount === 0 && !doc.classificationNeedsReview,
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
      comments: record.comments,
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
      comments: record.comments,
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

  // Atomic duplicate-approval protection: reject repeated approval of an already approved field.
  if (field.reviewStatus === 'approved') {
    throw conflict(`Field "${field.label}" has already been approved.`);
  }

  const trimmedComments = cleanDbString(comments.trim());
  const now = new Date();
  const threshold = await getThreshold(user.id);

  await prisma.$transaction(async (tx) => {
    const updated = await tx.extractedField.updateMany({
      where: { id: field.id, reviewStatus: { not: 'approved' } },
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
          trimmedComments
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
    await recordActivity(tx, {
      userId: user.id,
      documentId,
      kind: 'review',
      action: 'review.field_approved',
      title: 'Field approved',
      detail: `${field.label} ("${field.value ?? '—'}") approved by ${user.fullName}.`,
      metadata: { documentName: document.name, fieldKey: field.fieldKey, reviewerId: user.id },
    });
  });

  const { extraction: revalidated } = await revalidateForReview(user.id, documentId, extraction.id, threshold);
  const unresolvedCount = revalidated.fields.filter((f) => f.reviewStatus === 'pending').length;
  const hardErrorsCount = revalidated.fields.filter((f) => f.status === 'error' || f.status === 'missing').length;

  let finalization = null;
  if (unresolvedCount === 0 && !document.classificationNeedsReview) {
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
  const originalAiValue = field.originalValue ?? field.value;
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
      detail: `${field.label} changed from "${field.value ?? '—'}" to "${finalValue ?? '—'}" by ${user.fullName} (${cleanReason}).`,
      metadata: {
        documentName: document.name,
        fieldKey: field.fieldKey,
        originalValue: originalAiValue,
        previousValue: field.value,
        newValue: finalValue,
        reason: cleanReason,
      },
    });
  });

  const { extraction: revalidated } = await revalidateForReview(user.id, documentId, extraction.id, threshold);
  const unresolvedCount = revalidated.fields.filter((f) => f.reviewStatus === 'pending').length;

  let finalization = null;
  if (unresolvedCount === 0 && !document.classificationNeedsReview) {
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
    originalValue: originalAiValue,
    value: latestField.value,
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
      const created = await tx.reviewRecord.create({
        data: { documentId, reviewerId: user.id, decision: 'rejected', comments: finalComments },
      });
      await tx.document.update({
        where: { id: documentId },
        data: {
          status: 'failed',
          verification: 'failed',
          workflowState: 'REJECTED',
          approvedBy: null,
          approvedAt: null,
          finalVerifiedAt: null,
        },
      });
      await recordActivity(tx, {
        userId: user.id,
        documentId,
        kind: 'review',
        action: 'review.rejected',
        title: 'Document rejected',
        detail: `${user.fullName} rejected the document. ${finalComments}`,
        metadata: { documentName: document.name, decision: 'rejected', comments: finalComments },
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

  // Document-level approval: atomically mark any remaining pending fields approved, revalidate, then run final verification.
  const threshold = await getThreshold(user.id);
  const pendingFields = (extraction?.fields ?? []).filter((f) => f.reviewStatus === 'pending');

  const record = await prisma.$transaction(async (tx) => {
    const existingDocApproval = await tx.reviewRecord.findFirst({
      where: { documentId, fieldKey: null, decision: 'approved' },
      orderBy: { createdAt: 'desc' },
    });
    if (existingDocApproval && document.workflowState === 'APPROVED') {
      throw conflict('This document has already been approved.');
    }
    const created = await tx.reviewRecord.create({
      data: { documentId, reviewerId: user.id, decision: 'approved', comments: finalComments },
    });
    for (const field of pendingFields) {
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
      detail: `${user.fullName} approved flagged fields against source evidence.`,
      metadata: { documentName: document.name, decision: 'approved', comments: finalComments },
    });
    return created;
  });

  if (extraction) {
    await revalidateForReview(user.id, documentId, extraction.id, threshold);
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
