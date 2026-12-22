import {
  schemaFor,
  AMOUNT_FIELD_KEYS,
  TAX_FIELD_KEYS,
  DEFAULT_SENSITIVITY_POLICY,
  documentSensitivityLevel,
  isCriticalOrSensitiveField,
  isFieldRequiredForDocument,
  requiresSensitiveAuthorization,
  requiresSensitivityPolicyApproval,
  type DocumentContextMeta,
  type FieldDefinition,
  type SensitivityLevel,
  type SensitivityPolicy,
} from '../config/extractionSchemas.js';
import type {
  FrontendFieldStatus,
  InvoiceLineItem,
  MathValidationCheck,
  MathValidationReport,
  ValidationCategory,
  VerificationStatus,
} from '../types/index.js';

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
  category?: ValidationCategory | null;
  passed: boolean;
  message: string;
}

export interface ValidationOutcome {
  fields: FieldDraft[];
  results: ValidationResultDraft[];
  flaggedCount: number;
  errorsCount: number;
  warningsCount: number;
  mandatoryErrorsCount: number;
  optionalInconsistenciesCount: number;
  informationalWarningsCount: number;
  verification: VerificationStatus;
  documentStatus: 'completed' | 'requires_review';
  averageConfidence: number;
  mathValidation: MathValidationReport | null;
  sensitivityLevel: SensitivityLevel;
  sensitiveApprovalTriggered: boolean;
  verificationReason: string;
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

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

export function parseNumber(value: string | null | undefined): number | null {
  if (value === null || value === undefined) return null;
  const cleaned = String(value).replace(/[^0-9.-]+/g, '');
  if (cleaned === '' || cleaned === '-' || cleaned === '.') return null;
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) ? parsed : null;
}

function parsePercent(value: string | null | undefined): number | null {
  if (!value) return null;
  const match = String(value).match(/[+-]?\d+(?:\.\d+)?/);
  if (!match) return null;
  const parsed = Number(match[0]);
  return Number.isFinite(parsed) ? parsed : null;
}

const MONTH_NAMES: Record<string, number> = {
  jan: 1,
  january: 1,
  feb: 2,
  february: 2,
  mar: 3,
  march: 3,
  apr: 4,
  april: 4,
  may: 5,
  jun: 6,
  june: 6,
  jul: 7,
  july: 7,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  oct: 10,
  october: 10,
  nov: 11,
  november: 11,
  dec: 12,
  december: 12,
};

function makeUtcDate(year: number, month: number, day: number): Date | null {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return null;
  if (year < 1000 || year > 9999 || month < 1 || month > 12 || day < 1 || day > 31) return null;
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    Number.isNaN(date.getTime()) ||
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null;
  }
  return date;
}

function normalizeTwoDigitYear(rawYear: number, len: number): number {
  return len === 2 ? (rawYear <= 69 ? 2000 + rawYear : 1900 + rawYear) : rawYear;
}

/**
 * Validate and parse a date string into a timezone-safe UTC midnight Date.
 * Rejects impossible calendar dates (e.g. 31 February 2025, 2025-02-29) without rollover.
 */
export function parseDate(value: string | null): Date | null {
  if (!value) return null;
  const trimmed = value.trim().replace(/\s+/g, ' ');
  if (!trimmed) return null;

  // ISO yyyy-mm-dd / yyyy/mm/dd / yyyy.mm.dd
  const ymd = trimmed.match(/^(\d{4})[./-](\d{1,2})[./-](\d{1,2})$/);
  if (ymd) {
    return makeUtcDate(Number(ymd[1]), Number(ymd[2]), Number(ymd[3]));
  }

  // dd/mm/yyyy, dd-mm-yyyy, dd.mm.yyyy OR dd/mm/yy, dd-mm-yy, dd.mm.yy
  const dmy = trimmed.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{2}|\d{4})$/);
  if (dmy) {
    const day = Number(dmy[1]);
    const month = Number(dmy[2]);
    const year = normalizeTwoDigitYear(Number(dmy[3]), dmy[3].length);
    return makeUtcDate(year, month, day);
  }

  // Day Month Year: "30 July 2025", "30th Jul, 2025", "30-Jul-2025"
  const dMonthY = trimmed.match(/^(\d{1,2})(?:st|nd|rd|th)?[\s,./-]+([A-Za-z]+)[\s,./-]+(\d{2}|\d{4})$/i);
  if (dMonthY) {
    const month = MONTH_NAMES[dMonthY[2].toLowerCase()];
    if (!month) return null;
    const day = Number(dMonthY[1]);
    const year = normalizeTwoDigitYear(Number(dMonthY[3]), dMonthY[3].length);
    return makeUtcDate(year, month, day);
  }

  // Month Day Year: "July 30, 2025", "Dec 18 2026", "Jan 17, 27"
  const monthDY = trimmed.match(/^([A-Za-z]+)[\s,./-]+(\d{1,2})(?:st|nd|rd|th)?[\s,./-]+(\d{2}|\d{4})$/i);
  if (monthDY) {
    const month = MONTH_NAMES[monthDY[1].toLowerCase()];
    if (!month) return null;
    const day = Number(monthDY[2]);
    const year = normalizeTwoDigitYear(Number(monthDY[3]), monthDY[3].length);
    return makeUtcDate(year, month, day);
  }

  // ISO timestamp fallback (e.g. 2025-07-30T00:00:00Z)
  const isoTs = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})T/);
  if (isoTs) {
    return makeUtcDate(Number(isoTs[1]), Number(isoTs[2]), Number(isoTs[3]));
  }

  const parsed = Date.parse(trimmed);
  if (Number.isNaN(parsed)) return null;
  const fallback = new Date(parsed);
  return makeUtcDate(fallback.getUTCFullYear(), fallback.getUTCMonth() + 1, fallback.getUTCDate());
}

/**
 * Recognizes text describing a relative invoice due-date vs. issue-date ordering inconsistency
 * (without matching unrelated contradictions like duplicate/altered numbers or invalid formats).
 */
export function isDateOrderInconsistencyText(text: string | null | undefined): boolean {
  if (!text) return false;
  const normalized = text.trim().toLowerCase();
  if (!normalized) return false;
  return (
    /\bdue\s*date\b.*\b(prior\s+to|before|earlier\s+than|precedes?|older\s+than)\b.*\b(issue|invoice)\s*date\b/.test(normalized) ||
    /\b(prior\s+to|before|earlier\s+than|precedes?)\s+(the\s+)?(issue|invoice)\s*date\b/.test(normalized) ||
    /\b(issue|invoice)\s*date\b.*\b(after|later\s+than|follows?|following)\b.*\bdue\s*date\b/.test(normalized) ||
    /\b(after|later\s+than)\s+(the\s+)?due\s*date\b/.test(normalized)
  );
}

const INFORMATIONAL_RULES = new Set([
  'due_date_past_info',
  'ai_future_date_rejected',
  'ai_date_order_rejected',
  'ai_date_order_superseded',
]);

/**
 * Classify a validation result row into the three canonical verification categories:
 *   A. mandatory_error — blocking failure (missing mandatory, invalid format, math mismatch, genuine contradiction)
 *   B. optional_inconsistency — non-blocking warning requiring reviewer attention (e.g. due date before issue date)
 *   C. informational_warning — non-blocking observation that does not invalidate or block the document
 */
export function classifyValidationResult(
  rule: string,
  severity: 'info' | 'warning' | 'error' | string,
  passed: boolean,
): ValidationCategory | null {
  if (!passed && severity === 'error') return 'mandatory_error';
  if (!passed && severity === 'warning') return 'optional_inconsistency';
  if (INFORMATIONAL_RULES.has(rule) || (severity === 'info' && !passed)) return 'informational_warning';
  return null;
}

function formatCurrencyLike(original: string, amount: number): string {
  const symbolMatch = original.match(/^[^\d-]+/);
  const symbol = symbolMatch ? symbolMatch[0].trim() : '';
  const formatted = amount.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return symbol ? `${symbol}${formatted}` : formatted;
}

function calcTolerance(expected: number): number {
  // Handle rounding differences up to 0.5% capped at 1.00 (minimum 0.05 for penny rounding).
  return Math.max(0.05, Math.min(1.0, Math.abs(expected) * 0.005));
}

export function checkFormat(def: FieldDefinition, value: string): string | null {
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
 * Deterministic invoice mathematical validation engine.
 * Validates:
 *   1. Line item totals (qty × unitPrice − itemDiscount = lineTotal, or tax-inclusive variant)
 *   2. Single-summary qty × unit_price = subtotal (when no line items table is present)
 *   3. Subtotal reconciliation (sum of line totals = subtotal)
 *   4. Tax calculation ((subtotal − discount) × tax% = tax_amount, or subtotal × tax%)
 *   5. Grand total reconciliation (subtotal + tax − discount = total_amount, or tax-inclusive detection)
 *
 * Never mutates extracted values — reports mismatches explicitly for Human Verification.
 */
function runInvoiceMathValidation(
  byKey: Map<string, FieldDraft>,
  lineItems: InvoiceLineItem[],
  results: ValidationResultDraft[],
): MathValidationReport {
  const checks: MathValidationCheck[] = [];
  let taxInclusiveDetected = false;

  const subtotalDraft = byKey.get('subtotal');
  const taxDraft = byKey.get('tax_amount');
  const taxPctDraft = byKey.get('tax_percent');
  const discountDraft = byKey.get('discount');
  const qtyDraft = byKey.get('quantity');
  const unitPriceDraft = byKey.get('unit_price');
  const totalDraft = byKey.get('total_amount');

  const subtotal = parseNumber(subtotalDraft?.value);
  const taxAmount = parseNumber(taxDraft?.value);
  const taxPercent = parsePercent(taxPctDraft?.value);
  const discount = parseNumber(discountDraft?.value) ?? 0;
  const hasExplicitDiscount = parseNumber(discountDraft?.value) !== null;
  const qty = parseNumber(qtyDraft?.value);
  const unitPrice = parseNumber(unitPriceDraft?.value);
  const total = parseNumber(totalDraft?.value);

  const flagField = (draft: FieldDraft | undefined, rule: string, message: string, suggested?: number) => {
    results.push({ rule, fieldKey: draft?.fieldKey ?? null, severity: 'error', passed: false, message });
    if (draft) {
      draft.status = 'error';
      draft.note = draft.note && !draft.note.includes('below the') ? draft.note : message;
      if (suggested !== undefined) {
        draft.suggestedValue = formatCurrencyLike(draft.value ?? '', suggested);
      }
    }
  };

  // 1. Line item calculations
  const itemTotalsForSubtotal: number[] = [];
  const itemExTaxTotals: number[] = [];
  lineItems.forEach((item, idx) => {
    if (item.lineTotal !== null && Number.isFinite(item.lineTotal)) {
      itemTotalsForSubtotal.push(item.lineTotal);
      if (item.taxPercent !== null && item.taxPercent > 0) {
        itemExTaxTotals.push(round2(item.lineTotal / (1 + item.taxPercent / 100)));
      }
    }
    if (item.quantity === null || item.unitPrice === null || item.lineTotal === null) return;
    const itemDiscount = item.discount ?? 0;
    const baseExpected = round2(item.quantity * item.unitPrice - itemDiscount);
    const tol = calcTolerance(baseExpected);
    const diffBase = round2(item.lineTotal - baseExpected);
    let passed = Math.abs(diffBase) <= tol;
    let formula = `${item.quantity} × ${item.unitPrice.toLocaleString('en-IN')}${itemDiscount ? ` − ${itemDiscount.toLocaleString('en-IN')}` : ''}`;
    let expected = baseExpected;
    let inclusive = false;

    if (!passed && item.taxPercent !== null && item.taxPercent > 0) {
      const inclExpected = round2(baseExpected * (1 + item.taxPercent / 100));
      if (Math.abs(item.lineTotal - inclExpected) <= calcTolerance(inclExpected)) {
        passed = true;
        inclusive = true;
        taxInclusiveDetected = true;
        expected = inclExpected;
        formula = `(${formula}) × (1 + ${item.taxPercent}%)`;
      }
    }
    const diff = round2(item.lineTotal - expected);
    const label = `Line item ${idx + 1}: ${item.description.slice(0, 40)}`;
    const message = passed
      ? `${label} reconciles (${formula} = ${item.lineTotal.toLocaleString('en-IN')}${inclusive ? ', tax-inclusive' : ''}).`
      : `${label} mismatch: ${formula} = ${expected.toLocaleString('en-IN')}, but extracted item total is ${item.lineTotal.toLocaleString('en-IN')} (diff ${diff >= 0 ? '+' : ''}${diff.toLocaleString('en-IN')}).`;

    checks.push({
      id: `item_${idx + 1}`,
      label,
      formula,
      expected,
      actual: round2(item.lineTotal),
      difference: diff,
      tolerance: round2(calcTolerance(expected)),
      passed,
      taxInclusive: inclusive || undefined,
      affectedFields: ['subtotal', 'total_amount'],
      message,
    });
    if (passed) {
      results.push({ rule: 'line_item_calculation', fieldKey: 'subtotal', severity: 'info', passed: true, message });
    } else {
      flagField(subtotalDraft ?? totalDraft, 'line_item_calculation', message);
    }
  });

  // 1b. Single-item summary calculation (when top-level qty & unit_price exist without lineItems)
  if (lineItems.length === 0 && qty !== null && unitPrice !== null && (subtotal !== null || total !== null)) {
    const expected = round2(qty * unitPrice);
    const compareTarget = subtotal !== null ? subtotal : total!;
    const targetDraft = subtotal !== null ? subtotalDraft : totalDraft;
    const targetLabel = subtotal !== null ? 'Subtotal' : 'Grand total';
    const tol = calcTolerance(expected);
    const diff = round2(compareTarget - expected);
    let passed = Math.abs(diff) <= tol;
    let effectiveExpected = expected;
    let inclusive = false;

    if (!passed && subtotal === null && taxAmount !== null && Math.abs(total! - (expected + taxAmount - discount)) <= calcTolerance(expected + taxAmount - discount)) {
      passed = true;
      effectiveExpected = round2(expected + taxAmount - discount);
    } else if (!passed && subtotal === null && taxPercent !== null && Math.abs(total! - round2(expected * (1 + taxPercent / 100) - discount)) <= calcTolerance(expected)) {
      passed = true;
      inclusive = true;
      effectiveExpected = round2(expected * (1 + taxPercent / 100) - discount);
    }

    const formula = `${qty} × ${unitPrice.toLocaleString('en-IN')}`;
    const message = passed
      ? `${targetLabel} matches Quantity × Unit Price (${formula} = ${effectiveExpected.toLocaleString('en-IN')}${inclusive ? ', tax-inclusive' : ''}).`
      : `${targetLabel} mismatch: ${formula} = ${expected.toLocaleString('en-IN')}, but extracted ${targetLabel.toLowerCase()} is ${compareTarget.toLocaleString('en-IN')} (diff ${diff >= 0 ? '+' : ''}${diff.toLocaleString('en-IN')}).`;

    checks.push({
      id: 'item_summary',
      label: 'Item Calculation',
      formula,
      expected: effectiveExpected,
      actual: round2(compareTarget),
      difference: round2(compareTarget - effectiveExpected),
      tolerance: round2(tol),
      passed,
      taxInclusive: inclusive || undefined,
      affectedFields: subtotal !== null ? ['quantity', 'unit_price', 'subtotal'] : ['quantity', 'unit_price', 'total_amount'],
      message,
    });
    if (passed) {
      results.push({ rule: 'item_calculation', fieldKey: targetDraft?.fieldKey ?? 'subtotal', severity: 'info', passed: true, message });
    } else {
      flagField(targetDraft, 'item_calculation', message, expected);
    }
  }

  // 2. Subtotal check: sum of line item totals vs subtotal
  if (itemTotalsForSubtotal.length > 0 && subtotal !== null) {
    const sumItems = round2(itemTotalsForSubtotal.reduce((a, b) => a + b, 0));
    const tol = calcTolerance(sumItems);
    let passed = Math.abs(subtotal - sumItems) <= tol;
    let expected = sumItems;
    let inclusive = false;

    if (!passed && itemExTaxTotals.length === itemTotalsForSubtotal.length) {
      const exTaxSum = round2(itemExTaxTotals.reduce((a, b) => a + b, 0));
      if (Math.abs(subtotal - exTaxSum) <= calcTolerance(exTaxSum)) {
        passed = true;
        inclusive = true;
        taxInclusiveDetected = true;
        expected = exTaxSum;
      }
    }
    const diff = round2(subtotal - expected);
    const message = passed
      ? `Subtotal reconciles with sum of ${itemTotalsForSubtotal.length} line item${itemTotalsForSubtotal.length === 1 ? '' : 's'} (${expected.toLocaleString('en-IN')}${inclusive ? ', net of tax' : ''}).`
      : `Subtotal mismatch: sum of line items is ${sumItems.toLocaleString('en-IN')}, but extracted subtotal is ${subtotal.toLocaleString('en-IN')} (diff ${diff >= 0 ? '+' : ''}${diff.toLocaleString('en-IN')}).`;

    checks.push({
      id: 'subtotal_sum',
      label: 'Subtotal',
      formula: `Sum of ${itemTotalsForSubtotal.length} item total${itemTotalsForSubtotal.length === 1 ? '' : 's'}`,
      expected,
      actual: round2(subtotal),
      difference: diff,
      tolerance: round2(calcTolerance(expected)),
      passed,
      taxInclusive: inclusive || undefined,
      affectedFields: ['subtotal'],
      message,
    });
    if (passed) {
      results.push({ rule: 'invoice_subtotal', fieldKey: 'subtotal', severity: 'info', passed: true, message });
    } else {
      flagField(subtotalDraft, 'invoice_subtotal', message, expected);
    }
  }

  // 3. Tax calculation check: subtotal × tax% = tax_amount (or after discount)
  if (subtotal !== null && taxPercent !== null && taxAmount !== null) {
    const rawTaxExpected = round2(subtotal * (taxPercent / 100));
    const netTaxExpected = round2(Math.max(0, subtotal - discount) * (taxPercent / 100));
    const tol = calcTolerance(rawTaxExpected);
    let expected = rawTaxExpected;
    let formula = `${subtotal.toLocaleString('en-IN')} × ${taxPercent}%`;
    let passed = Math.abs(taxAmount - rawTaxExpected) <= tol;
    let inclusive = false;

    if (!passed && hasExplicitDiscount && Math.abs(taxAmount - netTaxExpected) <= calcTolerance(netTaxExpected)) {
      passed = true;
      expected = netTaxExpected;
      formula = `(${subtotal.toLocaleString('en-IN')} − ${discount.toLocaleString('en-IN')}) × ${taxPercent}%`;
    } else if (!passed && total !== null && Math.abs(subtotal - discount - total) <= calcTolerance(total)) {
      // Tax-inclusive invoice check: implied tax = total - total / (1 + rate)
      const impliedTax = round2(total - total / (1 + taxPercent / 100));
      if (Math.abs(taxAmount - impliedTax) <= calcTolerance(impliedTax)) {
        passed = true;
        inclusive = true;
        taxInclusiveDetected = true;
        expected = impliedTax;
        formula = `${total.toLocaleString('en-IN')} − (${total.toLocaleString('en-IN')} / (1 + ${taxPercent}%)) [tax-inclusive]`;
      }
    }

    const diff = round2(taxAmount - expected);
    const message = passed
      ? `Tax amount reconciles (${formula} = ${expected.toLocaleString('en-IN')}${inclusive ? ', tax-inclusive' : ''}).`
      : `Tax mismatch: ${formula} = ${expected.toLocaleString('en-IN')}, but extracted tax is ${taxAmount.toLocaleString('en-IN')} (diff ${diff >= 0 ? '+' : ''}${diff.toLocaleString('en-IN')}).`;

    checks.push({
      id: 'tax_calculation',
      label: 'Tax Calculation',
      formula,
      expected,
      actual: round2(taxAmount),
      difference: diff,
      tolerance: round2(calcTolerance(expected)),
      passed,
      taxInclusive: inclusive || undefined,
      affectedFields: ['tax_amount', 'tax_percent'],
      message,
    });
    if (passed) {
      results.push({ rule: 'invoice_tax', fieldKey: 'tax_amount', severity: 'info', passed: true, message });
    } else {
      flagField(taxDraft, 'invoice_tax', message, expected);
    }
  }

  // 3b. Multiple tax rates / per-line-item tax sum check
  if (taxAmount !== null && lineItems.length > 0) {
    const distinctRates = new Set(
      lineItems
        .map((item) => item.taxPercent)
        .filter((rate): rate is number => rate !== null && Number.isFinite(rate)),
    );
    const hasPerItemTaxData = lineItems.every(
      (item) =>
        (item.taxAmount !== null && Number.isFinite(item.taxAmount)) ||
        (item.quantity !== null &&
          item.unitPrice !== null &&
          item.taxPercent !== null &&
          Number.isFinite(item.taxPercent)),
    );
    if (hasPerItemTaxData && (distinctRates.size > 1 || taxPercent === null)) {
      const summedLineTax = round2(
        lineItems.reduce((sum, item) => {
          if (item.taxAmount !== null && Number.isFinite(item.taxAmount)) return sum + item.taxAmount;
          const base = Math.max(0, (item.quantity ?? 0) * (item.unitPrice ?? 0) - (item.discount ?? 0));
          return sum + round2(base * ((item.taxPercent ?? 0) / 100));
        }, 0),
      );
      const tol = calcTolerance(summedLineTax);
      const passed = Math.abs(taxAmount - summedLineTax) <= tol;
      const diff = round2(taxAmount - summedLineTax);
      const rateSummary = Array.from(distinctRates)
        .sort((a, b) => a - b)
        .map((r) => `${r}%`)
        .join(', ');
      const formula = rateSummary
        ? `Sum of line-item taxes (${rateSummary})`
        : 'Sum of line-item taxes';
      const message = passed
        ? `Tax amount reconciles across line items (${formula} = ${summedLineTax.toLocaleString('en-IN')}).`
        : `Tax mismatch: ${formula} = ${summedLineTax.toLocaleString('en-IN')}, but extracted tax is ${taxAmount.toLocaleString('en-IN')} (diff ${diff >= 0 ? '+' : ''}${diff.toLocaleString('en-IN')}).`;
      checks.push({
        id: 'multi_tax_rates',
        label: distinctRates.size > 1 ? 'Multiple Tax Rates' : 'Line-Item Tax Sum',
        formula,
        expected: summedLineTax,
        actual: round2(taxAmount),
        difference: diff,
        tolerance: round2(tol),
        passed,
        affectedFields: ['tax_amount'],
        message,
      });
      if (passed) {
        results.push({ rule: 'invoice_multi_tax', fieldKey: 'tax_amount', severity: 'info', passed: true, message });
      } else {
        flagField(taxDraft, 'invoice_multi_tax', message, summedLineTax);
      }
    }
  }

  // 4. Grand total check: subtotal + tax − discount = grand total (with tax-inclusive awareness)
  if (subtotal !== null && total !== null && (taxAmount !== null || hasExplicitDiscount)) {
    const tax = taxAmount ?? 0;
    const expected = round2(subtotal + tax - discount);
    const tol = calcTolerance(expected);
    let passed = Math.abs(total - expected) <= tol;
    let formula = `${subtotal.toLocaleString('en-IN')} + ${tax.toLocaleString('en-IN')}${hasExplicitDiscount ? ` − ${discount.toLocaleString('en-IN')}` : ''}`;
    let effectiveExpected = expected;
    let inclusive = false;

    if (!passed && tax > 0 && Math.abs(total - round2(subtotal - discount)) <= calcTolerance(total)) {
      // Tax-inclusive total (subtotal already includes tax)
      passed = true;
      inclusive = true;
      taxInclusiveDetected = true;
      effectiveExpected = round2(subtotal - discount);
      formula = `${subtotal.toLocaleString('en-IN')}${hasExplicitDiscount ? ` − ${discount.toLocaleString('en-IN')}` : ''} (tax-inclusive; includes ${tax.toLocaleString('en-IN')} tax)`;
    }

    const diff = round2(total - effectiveExpected);
    const message = passed
      ? inclusive
        ? `Grand total matches tax-inclusive subtotal (${effectiveExpected.toLocaleString('en-IN')}).`
        : 'Subtotal + tax − discount reconciles with the grand total.'
      : `Total ${total.toLocaleString('en-IN')} does not equal subtotal + tax${hasExplicitDiscount ? ' − discount' : ''} (${expected.toLocaleString('en-IN')}). Difference: ${diff >= 0 ? '+' : ''}${diff.toLocaleString('en-IN')}.`;

    checks.push({
      id: 'grand_total',
      label: 'Grand Total',
      formula,
      expected: effectiveExpected,
      actual: round2(total),
      difference: diff,
      tolerance: round2(calcTolerance(effectiveExpected)),
      passed,
      taxInclusive: inclusive || undefined,
      affectedFields: ['total_amount'],
      message,
    });
    if (passed) {
      results.push({ rule: 'arithmetic_total', fieldKey: 'total_amount', severity: 'info', passed: true, message });
    } else {
      flagField(totalDraft, 'arithmetic_total', message, expected);
    }
  }

  const failedCount = checks.filter((c) => !c.passed).length;
  const applicable = checks.length > 0;
  const passed = failedCount === 0;
  const summary = !applicable
    ? 'Insufficient numeric fields to run invoice arithmetic checks.'
    : passed
      ? `All ${checks.length} invoice mathematical check${checks.length === 1 ? '' : 's'} passed${taxInclusiveDetected ? ' (tax-inclusive pricing detected)' : ''}.`
      : `${failedCount} of ${checks.length} invoice mathematical check${checks.length === 1 ? '' : 's'} failed — flagged for Human Verification.`;

  return {
    applicable,
    passed,
    taxInclusive: taxInclusiveDetected,
    checks,
    failedCount,
    summary,
  };
}

/**
 * Selective, risk-based deterministic validation engine.
 * Combines AI output with rule checks:
 * - required fields
 * - risk-based confidence thresholds (strict for critical/sensitive fields, relaxed for minor optional metadata)
 * - format checks & AI suspicious signals
 * - full invoice mathematical validation (line items, subtotal, tax %, discount, grand total, tax-inclusive)
 */
export function validateFields(input: {
  documentType: string;
  fields: RawFieldInput[];
  lineItems?: InvoiceLineItem[];
  suspiciousValues: Array<{ field: string; issue: string }>;
  confidenceThreshold: number;
  requireSensitiveApproval?: boolean;
  sensitivityPolicy?: Partial<SensitivityPolicy>;
  approvedSensitiveKeys?: Set<string>;
  documentContext?: DocumentContextMeta;
  now?: Date;
}): ValidationOutcome {
  const defs = schemaFor(input.documentType);
  const now = input.now ?? new Date();
  const fieldContext: DocumentContextMeta = {
    ...input.documentContext,
    fields: input.fields.map((f) => ({ key: f.key, value: f.value })),
  };
  const effectivePolicy: SensitivityPolicy = {
    low: input.sensitivityPolicy?.low ?? DEFAULT_SENSITIVITY_POLICY.low,
    medium: input.sensitivityPolicy?.medium ?? DEFAULT_SENSITIVITY_POLICY.medium,
    high:
      input.sensitivityPolicy?.high ??
      (input.requireSensitiveApproval === false ? 'auto_if_valid' : DEFAULT_SENSITIVITY_POLICY.high),
  };
  const requireHighSensitivityApproval =
    input.requireSensitiveApproval !== false &&
    requiresSensitivityPolicyApproval('high', effectivePolicy);
  const rawByKey = new Map(input.fields.map((field) => [field.key, field]));
  const suspiciousByKey = new Map(input.suspiciousValues.map((item) => [item.field, item.issue]));
  const results: ValidationResultDraft[] = [];
  const drafts: FieldDraft[] = [];

  // Pre-evaluate Invoice issue_date vs. optional due_date ordering deterministically.
  const isInvoice = input.documentType === 'Invoice';
  const rawIssueDateVal = rawByKey.get('issue_date')?.value?.trim() || null;
  const rawDueDateVal = rawByKey.get('due_date')?.value?.trim() || null;
  const invoiceIssueDate = isInvoice ? parseDate(rawIssueDateVal) : null;
  const invoiceDueDate = isInvoice ? parseDate(rawDueDateVal) : null;
  const hasInvoiceDateOrderInconsistency =
    isInvoice &&
    invoiceIssueDate !== null &&
    invoiceDueDate !== null &&
    invoiceDueDate.getTime() < invoiceIssueDate.getTime();
  const invoiceDateOrderMessage =
    hasInvoiceDateOrderInconsistency && rawDueDateVal && rawIssueDateVal
      ? `Due date (${rawDueDateVal}) is earlier than the invoice date (${rawIssueDateVal}). This is a non-blocking optional-field inconsistency; both extracted dates were preserved as printed.`
      : null;

  // Non-critical optional metadata uses a relaxed threshold so clean documents aren't over-escalated.
  const relaxedThreshold = Math.min(Math.max(input.confidenceThreshold - 22, 55), 70);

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
      results.push({
        rule,
        fieldKey: def.key,
        severity,
        category: classifyValidationResult(rule, severity, false),
        passed: false,
        message,
      });
    };

    if (value === null) {
      if (isFieldRequiredForDocument(input.documentType, def, fieldContext)) {
        noteField('missing', 'required_field', 'error', `${def.label} is required but was not found in the document.`);
      } else {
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

      // Selective risk-based confidence threshold
      const fieldThreshold = isCriticalOrSensitiveField(def) ? input.confidenceThreshold : relaxedThreshold;
      if (confidence < fieldThreshold) {
        noteField(
          'warning',
          'confidence_threshold',
          'warning',
          `${def.label} reliability ${confidence.toFixed(1)}% is below the ${fieldThreshold}% threshold.`,
        );
      }

      // Explicit sensitive-data authorization rule (distinct from ordinary extraction).
      if (
        requireHighSensitivityApproval &&
        requiresSensitiveAuthorization(input.documentType, def.key) &&
        !input.approvedSensitiveKeys?.has(def.key)
      ) {
        noteField(
          'warning',
          'sensitive_data_authorization',
          'warning',
          `${def.label} contains high-sensitivity information requiring authorized human approval.`,
        );
      }

      // AI suspicious signal (guard against LLM hallucinating "future date" when date <= now,
      // and handle optional invoice due-date vs. issue-date ordering separately from mandatory errors).
      const suspicious = suspiciousByKey.get(def.key);
      if (suspicious) {
        const claimsFutureDate = /\b(in the future|future date)\b/i.test(suspicious);
        const parsedDate = def.type === 'date' ? parseDate(value) : null;
        const isFalseFutureClaim = claimsFutureDate && parsedDate !== null && parsedDate.getTime() <= now.getTime();
        const isInvoiceDateOrderClaim =
          isInvoice &&
          (def.key === 'due_date' || def.key === 'issue_date') &&
          isDateOrderInconsistencyText(suspicious);
        if (isFalseFutureClaim) {
          results.push({
            rule: 'ai_future_date_rejected',
            fieldKey: def.key,
            severity: 'info',
            category: 'informational_warning',
            passed: true,
            message: `${def.label} (${value}) was flagged by AI as future-dated, but deterministic check confirmed it is on or before ${now.toISOString().slice(0, 10)}.`,
          });
        } else if (isInvoiceDateOrderClaim) {
          if (hasInvoiceDateOrderInconsistency) {
            // Defer to the deterministic date_order_inconsistency warning recorded after field checks.
            results.push({
              rule: 'ai_date_order_superseded',
              fieldKey: def.key,
              severity: 'info',
              category: 'informational_warning',
              passed: true,
              message: `${def.label}: Date-order inconsistency recorded as a non-blocking optional-field inconsistency.`,
            });
          } else if (invoiceIssueDate !== null && invoiceDueDate !== null) {
            results.push({
              rule: 'ai_date_order_rejected',
              fieldKey: def.key,
              severity: 'info',
              category: 'informational_warning',
              passed: true,
              message: `${def.label}: AI flagged a date-order inconsistency, but deterministic comparison confirmed due date (${rawDueDateVal}) is on or after invoice date (${rawIssueDateVal}).`,
            });
          }
        } else {
          noteField('error', 'ai_inconsistency', 'error', `${def.label}: ${suspicious}`);
        }
      }

      // Expiry date in the past on time-sensitive credentials/IDs; due_date is recorded informatively
      // so historical invoices with accurate extraction still progress automatically.
      if (def.key === 'expiry_date') {
        const date = parseDate(value);
        if (date && date.getTime() < now.getTime()) {
          noteField('warning', 'date_in_past', 'warning', `${def.label} (${value}) is in the past.`);
        }
      } else if (def.key === 'due_date') {
        const date = parseDate(value);
        if (date && date.getTime() < now.getTime()) {
          results.push({
            rule: 'due_date_past_info',
            fieldKey: def.key,
            severity: 'info',
            category: 'informational_warning',
            passed: true,
            message: `${def.label} (${value}) is in the past (informational).`,
          });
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

  // Full mathematical validation for invoices.
  const byKey = new Map(drafts.map((draft) => [draft.fieldKey, draft]));
  const mathValidation = isInvoice
    ? runInvoiceMathValidation(byKey, input.lineItems ?? [], results)
    : null;

  // Deterministic non-blocking optional-field check: Invoice due_date earlier than issue_date.
  // Never mutates either extracted date and never classifies this optional inconsistency as a mandatory error.
  if (hasInvoiceDateOrderInconsistency && invoiceDateOrderMessage) {
    const dueDraft = byKey.get('due_date');
    results.push({
      rule: 'date_order_inconsistency',
      fieldKey: 'due_date',
      severity: 'warning',
      category: 'optional_inconsistency',
      passed: false,
      message: invoiceDateOrderMessage,
    });
    if (dueDraft && dueDraft.status !== 'error' && dueDraft.status !== 'missing') {
      dueDraft.status = 'warning';
      // Ensure the date-order inconsistency is always visible even if a confidence warning was recorded first.
      dueDraft.note = dueDraft.note && dueDraft.note !== invoiceDateOrderMessage
        ? `${invoiceDateOrderMessage} (${dueDraft.note})`
        : invoiceDateOrderMessage;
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

  // Normalize category on every result row (including math validation rows pushed inside helper).
  for (const row of results) {
    if (row.category === undefined) {
      row.category = classifyValidationResult(row.rule, row.severity, row.passed);
    }
  }

  const flagged = drafts.filter((draft) => draft.status === 'warning' || draft.status === 'error' || draft.status === 'missing');
  const errors = drafts.filter((draft) => draft.status === 'error' || draft.status === 'missing');
  const warnings = drafts.filter((draft) => draft.status === 'warning');
  const informationalWarnings = results.filter((row) => row.category === 'informational_warning');
  const withValues = drafts.filter((draft) => draft.value !== null);
  const averageConfidence =
    withValues.length > 0
      ? Math.round((withValues.reduce((sum, draft) => sum + draft.confidence, 0) / withValues.length) * 10) / 10
      : 0;

  const verification: VerificationStatus =
    errors.length > 0 ? 'mismatch' : warnings.length > 0 ? 'flagged' : 'passed';

  const populatedKeys = withValues.map((draft) => draft.fieldKey);
  const sensitivityLevel = documentSensitivityLevel(input.documentType, populatedKeys);
  const sensitiveApprovalTriggered = results.some(
    (r) => !r.passed && r.rule === 'sensitive_data_authorization',
  );
  const reasons: string[] = [];
  if (mathValidation?.applicable && !mathValidation.passed) {
    reasons.push(
      `Invoice mathematical validation failed (${mathValidation.failedCount} check${mathValidation.failedCount === 1 ? '' : 's'}).`,
    );
  }
  if (sensitiveApprovalTriggered) {
    reasons.push('Contains high-sensitivity information requiring authorized human verification.');
  }
  if (errors.length > 0 && !(mathValidation?.applicable && !mathValidation.passed)) {
    reasons.push(
      `${errors.length} mandatory validation error${errors.length === 1 ? '' : 's'} need attention.`,
    );
  }
  if (hasInvoiceDateOrderInconsistency && invoiceDateOrderMessage) {
    reasons.push(`Optional-field inconsistency: ${invoiceDateOrderMessage}`);
  }
  const otherWarningsCount = hasInvoiceDateOrderInconsistency
    ? warnings.filter((draft) => draft.fieldKey !== 'due_date').length
    : warnings.length;
  if (otherWarningsCount > 0 && !sensitiveApprovalTriggered) {
    reasons.push(
      `${otherWarningsCount} field${otherWarningsCount === 1 ? '' : 's'} fell below reliability or policy checks.`,
    );
  }
  const verificationReason =
    reasons.length > 0
      ? reasons.join(' ')
      : `Automatically verified (${sensitivityLevel} sensitivity; all required checks passed).`;

  return {
    fields: drafts,
    results,
    flaggedCount: flagged.length,
    errorsCount: errors.length,
    warningsCount: warnings.length,
    mandatoryErrorsCount: errors.length,
    optionalInconsistenciesCount: warnings.length,
    informationalWarningsCount: informationalWarnings.length,
    verification,
    documentStatus: flagged.length > 0 ? 'requires_review' : 'completed',
    averageConfidence,
    mathValidation,
    sensitivityLevel,
    sensitiveApprovalTriggered,
    verificationReason,
  };
}
