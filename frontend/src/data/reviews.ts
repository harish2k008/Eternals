import type {
  DocumentItem,
  ExtractedField,
  ReviewCase,
  ReviewDecision,
  ReviewEvidence,
  ReviewFlag,
  ReviewHistoryItem,
  ReviewPriority,
} from '../types';
import { buildExtraction } from './extraction';

function severityForField(field: ExtractedField): ReviewPriority {
  if (field.status === 'error' || field.status === 'missing') return 'High';
  if (field.confidence < 82) return 'High';
  return 'Medium';
}

function referenceRecordName(fieldId: string, doc: DocumentItem): string {
  switch (fieldId) {
    case 'tax_id':
    case 'vendor_tax_id':
      return `Vendor master · ${doc.vendor ?? 'Vendor record'}`;
    case 'holder_name':
      return 'Registry record · Company registry';
    case 'total_amount':
    case 'declared_value':
    case 'total_value':
      return 'Linked invoice · INV-2026-0847.pdf';
    case 'reference_number':
      return 'Purchase order · PO-4582';
    case 'change_percent':
      return 'Reconciliation workbook · Q4 2026';
    default:
      return 'Reference record · Workspace index';
  }
}

function buildEvidence(doc: DocumentItem, field: ExtractedField): ReviewEvidence[] {
  const primary: ReviewEvidence = {
    label: 'Source document',
    documentName: doc.name,
    reference: `Page 1 · Region ${field.regionId}`,
    snippet: `${field.label}: ${field.value}`,
  };

  if (field.suggestedValue) {
    return [
      primary,
      {
        label: 'Reference record',
        documentName: referenceRecordName(field.id, doc),
        reference: 'Matched field value',
        snippet: `${field.label}: ${field.suggestedValue}`,
      },
    ];
  }

  return [
    primary,
    {
      label: 'Extraction signal',
      documentName: 'Confidence model · OCR pass 2',
      reference: 'Auto-approval threshold 92.0%',
      snippet: `Field confidence ${field.confidence.toFixed(1)}% · ${field.note ?? 'Manual check required'}`,
    },
  ];
}

function buildFlag(doc: DocumentItem, field: ExtractedField): ReviewFlag {
  const severity = severityForField(field);
  const issue = field.note ?? 'Extracted value needs reviewer confirmation.';
  const explanation = field.suggestedValue
    ? `The pipeline extracted "${field.value}" for ${field.label.toLowerCase()}, but the reference record shows "${field.suggestedValue}". ${issue}`
    : `${issue} The field confidence of ${field.confidence.toFixed(1)}% is below the 92% auto-approval threshold, so a reviewer must confirm the value on the source page.`;

  return {
    id: `${doc.id}-${field.id}`,
    fieldId: field.id,
    fieldLabel: field.label,
    extractedValue: field.value,
    suggestedValue: field.suggestedValue,
    confidence: field.confidence,
    issue,
    explanation,
    severity,
    evidence: buildEvidence(doc, field),
  };
}

export function buildReviewCase(doc: DocumentItem): ReviewCase {
  const extraction = buildExtraction(doc);
  const flaggedFields = extraction.fields.filter(
    (field) => field.status === 'warning' || field.status === 'error' || field.status === 'missing',
  );
  const flags = flaggedFields.map((field) => buildFlag(doc, field));
  const priority: ReviewPriority = flags.some((flag) => flag.severity === 'High')
    ? 'High'
    : flags.length > 0
      ? 'Medium'
      : 'Low';
  const uploaded = new Date(doc.uploadedAt).getTime();
  const submittedAt = new Date(uploaded + 9 * 60_000).toISOString();
  const firstFlagAt = new Date(uploaded + 7 * 60_000).toISOString();

  const history: ReviewHistoryItem[] = [
    {
      id: `${doc.id}-history-1`,
      action: `Automated validation flagged ${flags.length} field${flags.length === 1 ? '' : 's'}`,
      actor: 'Eternals pipeline',
      timestamp: firstFlagAt,
      note: 'Confidence threshold 92% · cross-document checks included',
    },
    {
      id: `${doc.id}-history-2`,
      action: 'Assigned to human review queue',
      actor: 'Workflow rules',
      timestamp: submittedAt,
      note: `Priority ${priority} · ${doc.type} exception policy`,
    },
  ];

  return { documentId: doc.id, priority, flags, submittedAt, history };
}

const PRIORITY_RANK: Record<ReviewPriority, number> = { High: 0, Medium: 1, Low: 2 };

export function buildReviewQueue(
  docs: DocumentItem[],
  decisions: Record<string, ReviewDecision>,
): ReviewCase[] {
  return docs
    .filter((doc) => doc.status === 'pending_review' && !decisions[doc.id])
    .map(buildReviewCase)
    .sort((a, b) => {
      const rank = PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority];
      if (rank !== 0) return rank;
      return new Date(b.submittedAt).getTime() - new Date(a.submittedAt).getTime();
    });
}
