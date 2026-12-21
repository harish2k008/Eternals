import type { Document, ExtractedField } from '@prisma/client';
import { DOCUMENT_TYPES, isDocumentType, type DocumentTypeName } from '../config/extractionSchemas.js';
import type { FrontendDocumentStatus, FrontendFieldStatus, VerificationStatus } from '../types/index.js';

export type DocumentType = DocumentTypeName;
export { DOCUMENT_TYPES };

export function mapDocumentStatus(status: string): FrontendDocumentStatus {
  switch (status) {
    case 'completed':
      return 'verified';
    case 'requires_review':
      return 'pending_review';
    case 'failed':
      return 'failed';
    default:
      return 'processing';
  }
}

export function mapVerification(status: string): VerificationStatus {
  if (status === 'passed' || status === 'flagged' || status === 'mismatch' || status === 'failed') {
    return status;
  }
  return 'pending';
}

export function mapFieldStatus(status: string): FrontendFieldStatus {
  if (status === 'validated' || status === 'warning' || status === 'error' || status === 'missing') {
    return status;
  }
  return 'pending';
}

export interface SerializedDocument {
  id: string;
  name: string;
  type: DocumentType;
  uploadedAt: string;
  sizeBytes: number;
  pages: number;
  status: FrontendDocumentStatus;
  verification: VerificationStatus;
  confidence: number;
  classificationConfidence: number | null;
  classificationReason: string | null;
  classificationSource: string | null;
  classificationNeedsReview: boolean;
  classificationMeta: Record<string, unknown> | null;
  source: string;
  uploadedBy: string;
  vendor?: string;
  documentNumber?: string;
  amount?: number;
  rawStatus: string;
  workflowState: string;
  approvedBy?: string | null;
  approvedAt?: string | null;
  finalVerifiedAt?: string | null;
  mimeType: string;
  extension: string;
  createdAt: string;
  updatedAt: string;
  errorMessage?: string | null;
}

export function serializeDocument(doc: Document, uploadedBy: string): SerializedDocument {
  return {
    id: doc.id,
    name: doc.name,
    type: isDocumentType(doc.documentType) ? doc.documentType : 'Other',
    uploadedAt: doc.createdAt.toISOString(),
    sizeBytes: doc.sizeBytes,
    pages: doc.pageCount,
    status: mapDocumentStatus(doc.status),
    verification: mapVerification(doc.verification),
    confidence: doc.confidence ? Math.round(doc.confidence * 10) / 10 : 0,
    classificationConfidence:
      doc.classificationConfidence !== null && doc.classificationConfidence !== undefined
        ? Math.round(doc.classificationConfidence * 10) / 10
        : null,
    classificationReason: doc.classificationReason ?? null,
    classificationSource: doc.classificationSource ?? null,
    classificationNeedsReview: doc.classificationNeedsReview ?? false,
    classificationMeta:
      doc.classificationMeta && typeof doc.classificationMeta === 'object'
        ? (doc.classificationMeta as Record<string, unknown>)
        : null,
    source: doc.source,
    uploadedBy,
    vendor: doc.vendor ?? undefined,
    documentNumber: doc.documentNumber ?? undefined,
    amount: doc.amount ?? undefined,
    rawStatus: doc.status,
    workflowState: doc.workflowState,
    approvedBy: doc.approvedBy ?? null,
    approvedAt: doc.approvedAt?.toISOString() ?? null,
    finalVerifiedAt: doc.finalVerifiedAt?.toISOString() ?? null,
    mimeType: doc.mimeType,
    extension: doc.extension,
    createdAt: doc.createdAt.toISOString(),
    updatedAt: doc.updatedAt.toISOString(),
    errorMessage: doc.errorMessage,
  };
}

export function serializeField(field: ExtractedField) {
  return {
    id: field.fieldKey,
    fieldKey: field.fieldKey,
    group: field.groupName,
    label: field.label,
    value: field.value ?? '',
    originalValue: field.originalValue ?? undefined,
    confidence: Math.round(field.confidence * 10) / 10,
    status: mapFieldStatus(field.status),
    regionId: field.regionId,
    suggestedValue: field.suggestedValue ?? undefined,
    note: field.note ?? undefined,
    evidence: field.evidence ?? undefined,
    page: field.page,
    correctedBy: field.correctedBy ?? undefined,
    correctedAt: field.correctedAt?.toISOString() ?? undefined,
    reviewStatus: field.reviewStatus,
    reviewDecision: field.reviewDecision ?? undefined,
    reviewedBy: field.reviewedBy ?? undefined,
    reviewedByName: field.reviewedByName ?? undefined,
    reviewedAt: field.reviewedAt?.toISOString() ?? undefined,
    correctionReason: field.correctionReason ?? undefined,
  };
}
