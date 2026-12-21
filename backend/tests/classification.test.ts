import { describe, expect, it } from 'vitest';
import { evaluateDocumentIndicators, resolveClassification } from '../src/services/classification.service.js';

const INVOICE_SAMPLE = `
TAX INVOICE
Invoice Number: INV-2026-4410
Issue Date: 12 Dec 2026
Due Date: 11 Jan 2027
Payment Terms: Net 30
Vendor Name: Northwind Supply Co.
GSTIN: 27AABCN1234F1Z5
Bill To: Summit Retail Group
Ship To: Warehouse 4, Mumbai
Subtotal: INR 200,000.00
GST (18%): INR 36,000.00
Total Amount Due: INR 236,000.00
`;

const CERTIFICATE_SAMPLE = `
CERTIFICATE OF COMPLETION
This is to certify that Priya Sharma has successfully completed the Cloud Security Architecture program.
Certificate Number: CERT-2026-88912
Issuing Organization: Meridian Institute of Technology
Date of Issue: 10 Dec 2026
Expiry Date: 10 Dec 2028
Authorized Signature: Dr. R. Verma
Verification ID: VER-88912-MIT
`;

const RECEIPT_SAMPLE = `
OFFICIAL PAYMENT RECEIPT
Receipt No: RCP-2026-1092
Date: 15 Dec 2026
Payment Method: Credit Card
Amount Paid: USD 149.00
Thank you for your payment.
`;

const UNRELATED_SAMPLE = `
Weekly team notes about upcoming office renovation and parking schedule updates for next Monday.
Please contact facilities if you need a temporary badge.
`;

describe('hybrid document classification', () => {
  it('classifies invoices from content indicators even when AI guesses Other', () => {
    const decision = resolveClassification({
      text: INVOICE_SAMPLE,
      ai: {
        documentType: 'Other',
        vendor: 'Northwind Supply Co.',
        documentNumber: 'INV-2026-4410',
        confidence: 45,
        language: 'en',
        summary: 'Business document',
      },
    });
    expect(decision.documentType).toBe('Invoice');
    expect(decision.source).toBe('hybrid');
    expect(decision.conflictDetected).toBe(true);
    expect(decision.indicatorsMatched).toEqual(expect.arrayContaining(['Invoice Number', 'Bill To', 'Subtotal']));
  });

  it('classifies certificates with high confidence when AI and indicators agree', () => {
    const decision = resolveClassification({
      text: CERTIFICATE_SAMPLE,
      ai: {
        documentType: 'Certificate',
        vendor: 'Meridian Institute of Technology',
        documentNumber: 'CERT-2026-88912',
        confidence: 91,
        language: 'en',
        summary: 'Completion certificate for Priya Sharma',
        reasoning: 'Contains Certificate of Completion, Certificate Number, Issuing Organization, and Authorized Signature.',
      },
    });
    expect(decision.documentType).toBe('Certificate');
    expect(decision.confidence).toBeGreaterThanOrEqual(91);
    expect(decision.needsReview).toBe(false);
    expect(decision.source).toBe('hybrid');
  });

  it('classifies receipts accurately', () => {
    const decision = resolveClassification({ text: RECEIPT_SAMPLE, ai: null });
    expect(decision.documentType).toBe('Receipt');
    expect(decision.source).toBe('rules');
    expect(decision.indicatorsMatched).toEqual(expect.arrayContaining(['Receipt Number', 'Amount Paid']));
  });

  it('does not classify a document as Invoice merely because it contains an amount', () => {
    const scores = evaluateDocumentIndicators('Project budget discussion mentioned INR 245,000 for laptops next quarter.');
    const invoice = scores.find((s) => s.type === 'Invoice');
    expect(invoice?.qualifies ?? false).toBe(false);
  });

  it('does not classify a document as Certificate merely because it contains a person name', () => {
    const scores = evaluateDocumentIndicators('Priya Sharma attended the Monday standup meeting and shared status updates.');
    const cert = scores.find((s) => s.type === 'Certificate');
    expect(cert?.qualifies ?? false).toBe(false);
  });

  it('returns Other with needsReview=true for unrelated ambiguous content', () => {
    const decision = resolveClassification({
      text: UNRELATED_SAMPLE,
      ai: {
        documentType: 'Other',
        vendor: null,
        documentNumber: null,
        confidence: 55,
        language: 'en',
        summary: 'Internal office memo',
      },
    });
    expect(decision.documentType).toBe('Other');
    expect(decision.needsReview).toBe(true);
  });

  it('flags conflicting predictions between AI and strong content indicators for human confirmation', () => {
    const decision = resolveClassification({
      text: INVOICE_SAMPLE,
      ai: {
        documentType: 'Report',
        vendor: 'Northwind Supply Co.',
        documentNumber: 'INV-2026-4410',
        confidence: 78,
        language: 'en',
        summary: 'Financial summary',
      },
    });
    expect(decision.conflictDetected).toBe(true);
    expect(decision.needsReview).toBe(true);
    expect(decision.documentType).toBe('Invoice');
  });

  it('requests human confirmation on low-confidence AI classification', () => {
    const decision = resolveClassification({
      text: 'Brief illegible scan',
      ai: {
        documentType: 'Contract',
        vendor: null,
        documentNumber: null,
        confidence: 58,
        language: 'en',
        summary: 'Unclear agreement',
      },
    });
    expect(decision.documentType).toBe('Contract');
    expect(decision.needsReview).toBe(true);
    expect(decision.reason.toLowerCase()).toContain('low classification confidence');
  });
});
