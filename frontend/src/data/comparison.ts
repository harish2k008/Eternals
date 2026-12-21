import type {
  ComparableDocumentDef,
  ComparisonFieldDef,
  ComparisonResult,
  ComparisonRow,
  DuplicatePairResult,
} from '../types';
import { formatMoney } from '../utils/format';

export const COMPARISON_FIELDS: ComparisonFieldDef[] = [
  { id: 'legal_name', label: 'Legal entity name', group: 'Identity', reference: 'Page 1 · Header' },
  { id: 'tax_id', label: 'GSTIN / Tax ID', group: 'Identity', reference: 'Page 1 · Entity details' },
  { id: 'po_reference', label: 'PO reference', group: 'Reference', reference: 'Page 1 · Reference block' },
  { id: 'total_amount', label: 'Total amount', group: 'Financials', reference: 'Page 1 · Totals' },
  { id: 'effective_date', label: 'Effective date', group: 'Dates', reference: 'Page 1 · Dates' },
  { id: 'currency', label: 'Currency', group: 'Financials', reference: 'Page 1 · Totals' },
  { id: 'remittance_account', label: 'Remittance account', group: 'Banking', reference: 'Page 2 · Payment details' },
  { id: 'payment_terms', label: 'Payment terms', group: 'Banking', reference: 'Page 2 · Terms' },
];

export const CURATED_DOC_IDS = [
  'doc-0001',
  'doc-0005',
  'doc-0003',
  'doc-0004',
  'doc-0002',
  'doc-0006',
];

export const DEFAULT_COMPARISON_IDS = ['doc-0001', 'doc-0005', 'doc-0004'];

const NORTHWIND_BASE = {
  legal_name: 'Northwind Supply Co.',
  tax_id: '27AABCN1234F1Z5',
  po_reference: 'PO-4582',
  currency: 'INR',
  remittance_account: '•••• 4821',
  payment_terms: 'Net 30',
};

export const COMPARABLE_DOCS: Record<string, ComparableDocumentDef> = {
  'doc-0001': {
    docId: 'doc-0001',
    role: 'Primary invoice',
    values: {
      ...NORTHWIND_BASE,
      total_amount: formatMoney(245000),
      effective_date: 'Dec 18, 2026',
    },
  },
  'doc-0005': {
    docId: 'doc-0005',
    role: 'Related invoice',
    values: {
      ...NORTHWIND_BASE,
      total_amount: formatMoney(106200),
      effective_date: 'Dec 20, 2026',
    },
  },
  'doc-0003': {
    docId: 'doc-0003',
    role: 'Vendor onboarding form',
    values: {
      ...NORTHWIND_BASE,
      total_amount: formatMoney(252000),
      effective_date: 'Dec 18, 2026',
    },
  },
  'doc-0004': {
    docId: 'doc-0004',
    role: 'Supporting statement',
    values: {
      ...NORTHWIND_BASE,
      tax_id: '27AABCN1234F1Z8',
      total_amount: formatMoney(249500),
      effective_date: 'Dec 18, 2026',
      payment_terms: undefined,
    },
  },
  'doc-0002': {
    docId: 'doc-0002',
    role: 'Compliance certificate',
    values: {
      legal_name: 'Apex Compliance Ltd.',
      tax_id: 'GB-7729-4401',
      po_reference: undefined,
      total_amount: undefined,
      effective_date: 'Mar 02, 2026',
      currency: 'INR',
      remittance_account: undefined,
      payment_terms: undefined,
    },
  },
  'doc-0006': {
    docId: 'doc-0006',
    role: 'Renewal certificate',
    values: {
      legal_name: 'Apex Compliance Ltd.',
      tax_id: 'GB-7729-4401',
      po_reference: undefined,
      total_amount: undefined,
      effective_date: 'Mar 02, 2026',
      currency: 'INR',
      remittance_account: undefined,
      payment_terms: 'Net 15',
    },
  },
};

const CURATED_DUPLICATES: Record<
  string,
  { similarity: number; verdict: 'near' | 'clear'; note: string }
> = {
  'doc-0001|doc-0005': {
    similarity: 87,
    verdict: 'near',
    note: 'Same vendor, PO and bank account. Different invoice number and date, so this is treated as a recurring invoice, not a duplicate.',
  },
  'doc-0002|doc-0006': {
    similarity: 90,
    verdict: 'near',
    note: 'Same certificate holder and registration number. Issue date and terms differ, so this is a renewal copy.',
  },
  'doc-0003|doc-0004': {
    similarity: 64,
    verdict: 'clear',
    note: 'Different document types. Shared vendor, PO reference and bank account, with no duplicate signal.',
  },
};

function pairKey(a: string, b: string): string {
  return [a, b].sort().join('|');
}

export function buildComparison(docIds: string[]): ComparisonResult {
  const ids = docIds.filter((id) => Boolean(COMPARABLE_DOCS[id]));

  const rows: ComparisonRow[] = COMPARISON_FIELDS.map((field) => {
    const cellValues = ids.map((docId) => ({
      docId,
      value: COMPARABLE_DOCS[docId]?.values[field.id],
    }));
    const present = cellValues.filter(
      (cell): cell is { docId: string; value: string } =>
        typeof cell.value === 'string' && cell.value.trim().length > 0,
    );
    const distinct = new Set(present.map((cell) => cell.value));
    const hasMismatch = distinct.size > 1;
    const hasMissing = present.length < cellValues.length;
    const result: ComparisonRow['result'] =
      distinct.size === 0 ? 'missing' : hasMismatch ? 'mismatch' : hasMissing ? 'missing' : 'match';

    return {
      fieldId: field.id,
      label: field.label,
      group: field.group,
      reference: field.reference,
      result,
      cells: cellValues.map((cell) => ({
        docId: cell.docId,
        value: cell.value,
        status:
          typeof cell.value !== 'string' || cell.value.trim().length === 0
            ? 'missing'
            : hasMismatch
              ? 'mismatch'
              : 'match',
      })),
    };
  });

  const summary = rows.reduce(
    (acc, row) => {
      acc[row.result] += 1;
      return acc;
    },
    { total: rows.length, match: 0, mismatch: 0, missing: 0 },
  );

  const duplicates: DuplicatePairResult[] = [];
  for (let i = 0; i < ids.length; i += 1) {
    for (let j = i + 1; j < ids.length; j += 1) {
      const key = pairKey(ids[i], ids[j]);
      const curated = CURATED_DUPLICATES[key];
      if (curated) {
        duplicates.push({ key, firstId: ids[i], secondId: ids[j], ...curated });
      } else {
        const first = COMPARABLE_DOCS[ids[i]];
        const second = COMPARABLE_DOCS[ids[j]];
        const shared = COMPARISON_FIELDS.filter(
          (field) =>
            first?.values[field.id] &&
            second?.values[field.id] &&
            first.values[field.id] === second.values[field.id],
        ).length;
        const similarity = Math.min(82, 36 + shared * 6);
        duplicates.push({
          key,
          firstId: ids[i],
          secondId: ids[j],
          similarity,
          verdict: 'clear',
          note: 'Different document types or field patterns. No duplicate signal above the 85% threshold.',
        });
      }
    }
  }

  duplicates.sort((a, b) => b.similarity - a.similarity);

  return {
    rows,
    summary,
    duplicates,
    duplicateSummary: {
      exact: 0,
      near: duplicates.filter((pair) => pair.verdict === 'near').length,
      cleared: duplicates.filter((pair) => pair.verdict === 'clear').length,
    },
  };
}
