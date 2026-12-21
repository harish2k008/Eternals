import { schemaFor, AMOUNT_FIELD_KEYS, TAX_FIELD_KEYS, type FieldDefinition } from '../config/extractionSchemas.js';
import type { FrontendFieldStatus, VerificationStatus } from '../types/index.js';

export interface FieldDraft {
  fieldKey: string;
  label: string;
  groupName: string;
  value: string | null;
  confidence: number;
  status: FrontendFieldStatus;
  evidence: string | null;
  page: number;
  regionId: string;
  suggestedValue: string | null;
  note: string | null;
  orderIndex: number;
}

export interface ValidationResultDraft {
  rule: string;
  fieldKey: string | null;
  severity: 'info' | 'warning' | 'error';
  passed: boolean;
  message: string;
}

export interface ValidationOutcome {
  fields: FieldDraft[];
  results: ValidationResultDraft[];
  flaggedCount: number;
  errorsCount: number;
  warningsCount: number;
  verification: VerificationStatus;
  documentStatus: 'completed' | 'requires_review';
  averageConfidence: number;
}

export interface RawFieldInput {
  key: string;
  value: string | null;
  confidence: number;
  evidence: string | null;
  page: number;
}

const GSTIN_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function parseNumber(value: string | null): number | null {
  if (!value) return null;
  const cleaned = value.replace(/[^0-9.-]+/g, '');
  if (cleaned === '' || cleaned === '-' || cleaned === '.') return null;
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) ? parsed : null;
}

function parseDate(value: string | null): Date | null {
  if (!value) return null;
  const trimmed = value.trim();
  // dd/mm/yyyy or dd-mm-yyyy
  const dmy = trimmed.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (dmy) {
    const date = new Date(Number(dmy[3]), Number(dmy[2]) - 1, Number(dmy[1]));
    return Number.isNaN(date.getTime()) ? null : date;
  }
  const parsed = Date.parse(trimmed);
  if (Number.isNaN(parsed)) return null;
  return new Date(parsed);
}

function formatCurrencyLike(original: string, amount: number): string {
  const symbolMatch = original.match(/^[^\d-]+/);
  const symbol = symbolMatch ? symbolMatch[0].trim() : '';
  const formatted = amount.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return symbol ? `${symbol}${formatted}` : formatted;
}

function checkFormat(def: FieldDefinition, value: string): string | null {
  switch (def.type) {
    case 'date':
      return parseDate(value) ? null : 'Value is not a recognised date.';
    case 'email':
      return EMAIL_REGEX.test(value) ? null : 'Value is not a valid email address.';
    case 'tax_id':
      return GSTIN_REGEX.test(value.toUpperCase().replace(/\s+/g, ''))
        ? null
        : 'Value does not match the GSTIN format (for example 27AABCN1234F1Z5).';
    case 'currency':
    case 'number':
      return parseNumber(value) === null ? 'Value is not a valid number.' : null;
    case 'percent':
      return /[+-]?\d+(\.\d+)?\s*%/.test(value) ? null : 'Value is not a valid percentage.';
    default:
      return null;
  }
}

/**
 * Deterministic validation engine. Combines AI output with rule checks:
 * required fields, confidence threshold, formats, arithmetic consistency and expiry dates.
 */
export function validateFields(input: {
  documentType: string;
  fields: RawFieldInput[];
  suspiciousValues: Array<{ field: string; issue: string }>;
  confidenceThreshold: number;
  now?: Date;
}): ValidationOutcome {
  const defs = schemaFor(input.documentType);
  const now = input.now ?? new Date();
  const rawByKey = new Map(input.fields.map((field) => [field.key, field]));
  const suspiciousByKey = new Map(input.suspiciousValues.map((item) => [item.field, item.issue]));
  const results: ValidationResultDraft[] = [];
  const drafts: FieldDraft[] = [];

  defs.forEach((def, index) => {
    const raw = rawByKey.get(def.key);
    const value = raw?.value?.trim() ? raw.value.trim() : null;
    const confidence = raw?.confidence ?? 0;
    let status: FrontendFieldStatus = 'validated';
    let note: string | null = null;
    let suggestedValue: string | null = null;

    const noteField = (nextStatus: FrontendFieldStatus, rule: string, severity: 'warning' | 'error', message: string) => {
      const rank: Record<FrontendFieldStatus, number> = { validated: 0, pending: 0, warning: 1, missing: 2, error: 3 };
      if (rank[nextStatus] > rank[status]) {
        status = nextStatus;
        note = message;
      } else if (!note) {
        note = message;
      }
      results.push({ rule, fieldKey: def.key, severity, passed: false, message });
    };

    if (value === null) {
      if (def.required) {
        noteField('missing', 'required_field', 'error', `${def.label} is required but was not found in the document.`);
      } else {
        // Optional field that is absent: keep it unflagged and mention it as information.
        results.push({
          rule: 'optional_field_absent',
          fieldKey: def.key,
          severity: 'info',
          passed: true,
          message: `${def.label} is optional and was not present.`,
        });
      }
    } else {
      // Format checks
      const formatIssue = checkFormat(def, value);
      if (formatIssue) noteField('error', `format_${def.type}`, 'error', `${def.label}: ${formatIssue}`);

      // Confidence threshold
      if (confidence < input.confidenceThreshold) {
        noteField(
          'warning',
          'confidence_threshold',
          'warning',
          `${def.label} confidence ${confidence.toFixed(1)}% is below the ${input.confidenceThreshold}% threshold.`,
        );
      }

      // AI suspicious signal (guard against LLM hallucinating "future date" when date <= now)
      const suspicious = suspiciousByKey.get(def.key);
      if (suspicious) {
        const claimsFutureDate = /\b(in the future|future date)\b/i.test(suspicious);
        const parsedDate = def.type === 'date' ? parseDate(value) : null;
        const isFalseFutureClaim = claimsFutureDate && parsedDate !== null && parsedDate.getTime() <= now.getTime();
        if (isFalseFutureClaim) {
          results.push({
            rule: 'ai_future_date_rejected',
            fieldKey: def.key,
            severity: 'info',
            passed: true,
            message: `${def.label} (${value}) was flagged by AI as future-dated, but deterministic check confirmed it is on or before ${now.toISOString().slice(0, 10)}.`,
          });
        } else {
          noteField('error', 'ai_inconsistency', 'error', `${def.label}: ${suspicious}`);
        }
      }

      // Expiry date / due date in the past
      if (def.key === 'expiry_date' || def.key === 'due_date') {
        const date = parseDate(value);
        if (date && date.getTime() < now.getTime()) {
          noteField('warning', 'date_in_past', 'warning', `${def.label} (${value}) is in the past.`);
        }
      }
    }

    drafts.push({
      fieldKey: def.key,
      label: def.label,
      groupName: def.group,
      value,
      confidence: value === null ? 0 : Math.round(Math.min(100, Math.max(0, confidence)) * 10) / 10,
      status,
      evidence: raw?.evidence ?? null,
      page: raw?.page ?? 1,
      regionId: `R-${String(index + 1).padStart(2, '0')}`,
      suggestedValue,
      note,
      orderIndex: index,
    });
  });

  // Arithmetic consistency for invoices: subtotal + tax must equal total.
  const byKey = new Map(drafts.map((draft) => [draft.fieldKey, draft]));
  if (input.documentType === 'Invoice') {
    const subtotal = parseNumber(byKey.get('subtotal')?.value ?? null);
    const tax = parseNumber(byKey.get('tax_amount')?.value ?? null);
    const totalDraft = byKey.get('total_amount');
    const total = parseNumber(totalDraft?.value ?? null);
    if (subtotal !== null && tax !== null && total !== null) {
      const expected = Math.round((subtotal + tax) * 100) / 100;
      const tolerance = Math.max(1, Math.abs(total) * 0.01);
      if (Math.abs(expected - total) > tolerance) {
        const message = `Total ${total.toLocaleString('en-IN')} does not equal subtotal + tax (${expected.toLocaleString('en-IN')}).`;
        results.push({ rule: 'arithmetic_total', fieldKey: 'total_amount', severity: 'error', passed: false, message });
        if (totalDraft) {
          totalDraft.status = 'error';
          totalDraft.note = totalDraft.note ?? message;
          totalDraft.suggestedValue = formatCurrencyLike(totalDraft.value ?? '', expected);
        }
      } else {
        results.push({
          rule: 'arithmetic_total',
          fieldKey: 'total_amount',
          severity: 'info',
          passed: true,
          message: 'Subtotal + tax reconciles with the total.',
        });
      }
    }
  }

  // Validate tax identifiers and amount fields are recorded as passed checks.
  for (const draft of drafts) {
    const def = defs.find((item) => item.key === draft.fieldKey);
    if (!def || draft.value === null) continue;
    if (TAX_FIELD_KEYS.includes(def.key) && draft.status !== 'error' && draft.status !== 'missing') {
      results.push({ rule: 'tax_id_format', fieldKey: def.key, severity: 'info', passed: true, message: `${def.label} format checks passed.` });
    }
    if (AMOUNT_FIELD_KEYS.includes(def.key) && draft.status === 'validated') {
      results.push({ rule: 'amount_numeric', fieldKey: def.key, severity: 'info', passed: true, message: `${def.label} is numeric.` });
    }
  }

  const flagged = drafts.filter((draft) => draft.status === 'warning' || draft.status === 'error' || draft.status === 'missing');
  const errors = drafts.filter((draft) => draft.status === 'error' || draft.status === 'missing');
  const warnings = drafts.filter((draft) => draft.status === 'warning');
  const withValues = drafts.filter((draft) => draft.value !== null);
  const averageConfidence =
    withValues.length > 0
      ? Math.round((withValues.reduce((sum, draft) => sum + draft.confidence, 0) / withValues.length) * 10) / 10
      : 0;

  const verification: VerificationStatus =
    errors.length > 0 ? 'mismatch' : warnings.length > 0 ? 'flagged' : 'passed';

  return {
    fields: drafts,
    results,
    flaggedCount: flagged.length,
    errorsCount: errors.length,
    warningsCount: warnings.length,
    verification,
    documentStatus: flagged.length > 0 ? 'requires_review' : 'completed',
    averageConfidence,
  };
}
