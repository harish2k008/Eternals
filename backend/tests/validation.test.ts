import { describe, expect, it } from 'vitest';
import { validateFields } from '../src/services/validation.service.js';

const invoiceFields = (overrides: Record<string, { value: string | null; confidence?: number }> = {}) => {
  const base: Array<{ key: string; value: string | null; confidence: number; evidence: string | null; page: number }> = [
    { key: 'invoice_number', value: 'INV-2026-0001', confidence: 98, evidence: 'Invoice No: INV-2026-0001', page: 1 },
    { key: 'issue_date', value: 'Dec 18, 2026', confidence: 97, evidence: null, page: 1 },
    { key: 'due_date', value: 'Jan 17, 2027', confidence: 96, evidence: null, page: 1 },
    { key: 'vendor_name', value: 'Northwind Supply Co.', confidence: 99, evidence: null, page: 1 },
    { key: 'vendor_tax_id', value: '27AABCN1234F1Z5', confidence: 97, evidence: null, page: 1 },
    { key: 'buyer_name', value: 'Summit Retail Group', confidence: 98, evidence: null, page: 1 },
    { key: 'subtotal', value: '₹2,20,000.00', confidence: 97, evidence: null, page: 1 },
    { key: 'tax_amount', value: '₹25,000.00', confidence: 97, evidence: null, page: 1 },
    { key: 'total_amount', value: '₹2,45,000.00', confidence: 98, evidence: null, page: 1 },
  ];
  return base.map((field) => {
    const override = overrides[field.key];
    if (!override) return field;
    return { ...field, value: override.value, confidence: override.confidence ?? field.confidence };
  });
};

describe('validation engine', () => {
  it('passes a clean invoice', () => {
    const outcome = validateFields({
      documentType: 'Invoice',
      fields: invoiceFields(),
      suspiciousValues: [],
      confidenceThreshold: 92,
    });
    expect(outcome.verification).toBe('passed');
    expect(outcome.documentStatus).toBe('completed');
    expect(outcome.flaggedCount).toBe(0);
    expect(outcome.fields.every((field) => field.status === 'validated')).toBe(true);
  });

  it('flags arithmetic mismatch and suggests the corrected total', () => {
    const outcome = validateFields({
      documentType: 'Invoice',
      fields: invoiceFields({ total_amount: { value: '₹2,52,000.00' } }),
      suspiciousValues: [],
      confidenceThreshold: 92,
    });
    const total = outcome.fields.find((field) => field.fieldKey === 'total_amount');
    expect(total?.status).toBe('error');
    expect(total?.suggestedValue).toContain('2,45,000.00');
    expect(outcome.verification).toBe('mismatch');
    expect(outcome.documentStatus).toBe('requires_review');
  });

  it('flags low confidence fields as warnings', () => {
    const outcome = validateFields({
      documentType: 'Invoice',
      fields: invoiceFields({ vendor_tax_id: { value: '27AABCN1234F1Z5', confidence: 70 } }),
      suspiciousValues: [],
      confidenceThreshold: 92,
    });
    const tax = outcome.fields.find((field) => field.fieldKey === 'vendor_tax_id');
    expect(tax?.status).toBe('warning');
    expect(outcome.verification).toBe('flagged');
  });

  it('marks missing required fields and reports absent optional fields without flagging them', () => {
    const outcome = validateFields({
      documentType: 'Invoice',
      fields: invoiceFields({ invoice_number: { value: null }, due_date: { value: null } }),
      suspiciousValues: [],
      confidenceThreshold: 92,
    });
    expect(outcome.fields.find((field) => field.fieldKey === 'invoice_number')?.status).toBe('missing');
    expect(outcome.fields.find((field) => field.fieldKey === 'due_date')?.status).toBe('validated');
    expect(outcome.verification).toBe('mismatch');
  });

  it('rejects an invalid GSTIN format', () => {
    const outcome = validateFields({
      documentType: 'Invoice',
      fields: invoiceFields({ vendor_tax_id: { value: 'NOT-A-GSTIN' } }),
      suspiciousValues: [],
      confidenceThreshold: 92,
    });
    expect(outcome.fields.find((field) => field.fieldKey === 'vendor_tax_id')?.status).toBe('error');
  });

  it('treats AI suspicious values as errors', () => {
    const outcome = validateFields({
      documentType: 'Invoice',
      fields: invoiceFields(),
      suspiciousValues: [{ field: 'invoice_number', issue: 'Invoice number appears twice with different digits.' }],
      confidenceThreshold: 92,
    });
    const field = outcome.fields.find((item) => item.fieldKey === 'invoice_number');
    expect(field?.status).toBe('error');
    expect(field?.note).toContain('appears twice');
  });
});
