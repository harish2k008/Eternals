import { prisma } from '../config/prisma.js';
import { serializeDocument } from '../utils/serialize.js';
import { maskSensitiveFieldValue, maskSensitiveText } from '../utils/masking.js';
import type { AuthUser } from '../types/index.js';

const COMPARISON_FIELDS = [
  { id: 'legal_name', label: 'Legal entity name', group: 'Identity', reference: 'Page 1 · Header' },
  { id: 'tax_id', label: 'GSTIN / Tax ID', group: 'Identity', reference: 'Page 1 · Entity details' },
  { id: 'po_reference', label: 'PO reference', group: 'Reference', reference: 'Page 1 · Reference block' },
  { id: 'total_amount', label: 'Total amount', group: 'Financials', reference: 'Page 1 · Totals' },
  { id: 'effective_date', label: 'Effective date', group: 'Dates', reference: 'Page 1 · Dates' },
  { id: 'currency', label: 'Currency', group: 'Financials', reference: 'Page 1 · Totals' },
  { id: 'remittance_account', label: 'Remittance account', group: 'Banking', reference: 'Page 2 · Payment details' },
  { id: 'payment_terms', label: 'Payment terms', group: 'Banking', reference: 'Page 2 · Terms' },
] as const;

const VALUE_SOURCES: Record<string, string[]> = {
  legal_name: ['vendor_name', 'applicant_name', 'entity_name', 'holder_name', 'owner', 'account_holder', 'candidate_name', 'bank_name', 'issuing_authority'],
  tax_id: ['vendor_tax_id', 'tax_id'],
  po_reference: ['reference_number', 'po_number', 'invoice_number', 'certificate_number'],
  total_amount: ['total_amount', 'declared_value', 'total_value', 'closing_balance'],
  effective_date: ['issue_date', 'effective_date', 'submission_date', 'prepared_date', 'document_date'],
  currency: ['currency'],
  remittance_account: ['account_number'],
  payment_terms: ['payment_terms'],
};

function deriveValues(fields: Array<{ fieldKey: string; value: string | null }>): Record<string, string | undefined> {
  const map = new Map(fields.map((field) => [field.fieldKey, field.value]));
  const values: Record<string, string | undefined> = {};
  for (const key of Object.keys(VALUE_SOURCES)) {
    const source = VALUE_SOURCES[key].find((candidate) => map.get(candidate));
    values[key] = source ? map.get(source) ?? undefined : undefined;
  }
  const amount = values.total_amount;
  if (amount && !values.currency) {
    if (/₹|INR|Rs\.?/i.test(amount)) values.currency = 'INR';
    else if (/\$|USD/.test(amount)) values.currency = 'USD';
    else if (/€|EUR/.test(amount)) values.currency = 'EUR';
    else if (/£|GBP/.test(amount)) values.currency = 'GBP';
  }
  return values;
}

type CandidateDoc = {
  id: string;
  name: string;
  type: string;
  status: string;
  vendor: string | null;
  extractionFields: Array<{ fieldKey: string; value: string | null }>;
  checksum: string;
};

async function loadCandidateDocs(userId: string, ids?: string[]): Promise<CandidateDoc[]> {
  const documents = await prisma.document.findMany({
    where: {
      userId,
      ...(ids ? { id: { in: ids } } : {}),
      extractions: { some: {} },
    },
    include: {
      extractions: {
        orderBy: { version: 'desc' },
        take: 1,
        include: { fields: { orderBy: { orderIndex: 'asc' } } },
      },
    },
    orderBy: { createdAt: 'desc' },
    take: ids ? 4 : 12,
  });
  return documents.map((doc) => ({
    id: doc.id,
    name: doc.name,
    type: doc.documentType,
    status: doc.status,
    vendor: doc.vendor,
    checksum: doc.checksum,
    extractionFields: (doc.extractions[0]?.fields ?? []).map((field) => ({
      fieldKey: field.fieldKey,
      value: field.value,
    })),
  }));
}

function maskDerivedValues(
  values: Record<string, string | undefined>,
  docType: string,
  docName: string,
): Record<string, string | undefined> {
  const out: Record<string, string | undefined> = {};
  for (const [key, val] of Object.entries(values)) {
    if (val === undefined) continue;
    if (key === 'remittance_account') {
      out[key] = maskSensitiveFieldValue('account_number', val, docType, { documentType: docType, documentName: docName }) ?? undefined;
    } else if (key === 'po_reference') {
      out[key] = maskSensitiveFieldValue('document_number', val, docType, { documentType: docType, documentName: docName }) ?? undefined;
    } else {
      out[key] = maskSensitiveText(val, { documentType: docType, documentName: docName });
    }
  }
  return out;
}

export async function getComparisonCandidates(user: AuthUser) {
  const [docs, allDocs] = await Promise.all([
    loadCandidateDocs(user.id),
    prisma.document.findMany({ where: { userId: user.id }, orderBy: { createdAt: 'desc' } }),
  ]);
  const candidates: Record<string, { docId: string; role: string; values: Record<string, string | undefined> }> = {};
  for (const doc of docs) {
    candidates[doc.id] = {
      docId: doc.id,
      role: `${doc.type} · ${doc.status === 'requires_review' ? 'needs review' : doc.status}`,
      values: maskDerivedValues(deriveValues(doc.extractionFields), doc.type, doc.name),
    };
  }
  return {
    documents: allDocs.map((doc) => serializeDocument(doc, user.fullName)),
    candidates,
    candidateIds: docs.map((doc) => doc.id),
    fields: COMPARISON_FIELDS,
  };
}

export async function compareDocuments(user: AuthUser, ids: string[]) {
  const docs = await loadCandidateDocs(user.id, ids);
  const ordered = ids.map((id) => docs.find((doc) => doc.id === id)).filter(Boolean) as CandidateDoc[];
  const valueById = new Map(ordered.map((doc) => [doc.id, deriveValues(doc.extractionFields)]));

  const rows = COMPARISON_FIELDS.map((field) => {
    const cells = ordered.map((doc) => ({ docId: doc.id, value: valueById.get(doc.id)?.[field.id] }));
    const present = cells.filter((cell): cell is { docId: string; value: string } => Boolean(cell.value && cell.value.trim()));
    const distinct = new Set(present.map((cell) => cell.value));
    const hasMismatch = distinct.size > 1;
    const hasMissing = present.length < cells.length && cells.length > 0;
    const result = distinct.size === 0 ? 'missing' : hasMismatch ? 'mismatch' : hasMissing ? 'missing' : 'match';
    return {
      fieldId: field.id,
      label: field.label,
      group: field.group,
      reference: field.reference,
      result,
      cells: cells.map((cell) => {
        const doc = ordered.find((d) => d.id === cell.docId);
        const maskedCellValue =
          cell.value === undefined
            ? undefined
            : field.id === 'remittance_account'
              ? maskSensitiveFieldValue('account_number', cell.value, doc?.type, {
                  documentType: doc?.type,
                  documentName: doc?.name,
                }) ?? undefined
              : field.id === 'po_reference'
                ? maskSensitiveFieldValue('document_number', cell.value, doc?.type, {
                    documentType: doc?.type,
                    documentName: doc?.name,
                  }) ?? undefined
                : maskSensitiveText(cell.value, {
                    documentType: doc?.type,
                    documentName: doc?.name,
                  });
        return {
          docId: cell.docId,
          value: maskedCellValue,
          status: !cell.value || !cell.value.trim() ? 'missing' : hasMismatch ? 'mismatch' : 'match',
        };
      }),
    };
  });

  const summary: { total: number; match: number; mismatch: number; missing: number } = {
    total: rows.length,
    match: 0,
    mismatch: 0,
    missing: 0,
  };
  for (const row of rows) {
    if (row.result === 'match') summary.match += 1;
    else if (row.result === 'mismatch') summary.mismatch += 1;
    else summary.missing += 1;
  }

  const duplicates = [];
  for (let i = 0; i < ordered.length; i += 1) {
    for (let j = i + 1; j < ordered.length; j += 1) {
      const first = ordered[i];
      const second = ordered[j];
      const firstValues = valueById.get(first.id) ?? {};
      const secondValues = valueById.get(second.id) ?? {};
      const comparable = COMPARISON_FIELDS.filter(
        (field) => firstValues[field.id] && secondValues[field.id],
      );
      const equal = comparable.filter((field) => firstValues[field.id] === secondValues[field.id]);
      const withAny = COMPARISON_FIELDS.filter((field) => firstValues[field.id] || secondValues[field.id]);
      const similarity =
        first.checksum === second.checksum
          ? 100
          : withAny.length > 0
            ? Math.round(((equal.length + withAny.length * 0.25) / (withAny.length * 1.25)) * 100)
            : 0;
      const isExact = first.checksum === second.checksum;
      const verdict = isExact ? 'exact' : similarity >= 85 ? 'near' : 'clear';
      const note = isExact
        ? 'Exact duplicate (identical SHA-256 checksum). Confirm before release.'
        : verdict === 'near'
          ? `${equal.length} of ${comparable.length} shared fields match. Similarity ${similarity}% is at or above the 85% duplicate threshold; confirm before release.`
          : `Different values or document types. Similarity ${similarity}% is below the 85% duplicate threshold.`;
      duplicates.push({
        key: [first.id, second.id].sort().join('|'),
        firstId: first.id,
        secondId: second.id,
        similarity,
        verdict,
        note,
      });
    }
  }
  duplicates.sort((a, b) => b.similarity - a.similarity);

  return {
    rows,
    summary,
    duplicates,
    duplicateSummary: {
      exact: duplicates.filter((pair) => pair.verdict === 'exact').length,
      near: duplicates.filter((pair) => pair.verdict === 'near').length,
      cleared: duplicates.filter((pair) => pair.verdict === 'clear').length,
    },
  };
}
