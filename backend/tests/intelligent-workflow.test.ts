import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import JSZip from 'jszip';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/services/gemini.service.js', () => ({
  classifyDocument: vi.fn(),
  extractDocument: vi.fn(),
  transcribeDocumentImage: vi.fn(async () => ({ containsHandwriting: false, transcribedText: null, handwritingUncertainty: [] })),
  isGeminiConfigured: vi.fn(() => true),
  getGeminiModel: vi.fn(() => 'gemini-test-model'),
  getGeminiFallbackModel: vi.fn(() => 'gemini-fallback-test-model'),
}));

import { classifyDocument, extractDocument } from '../src/services/gemini.service.js';
import { validateFields } from '../src/services/validation.service.js';
import { analyzeImageQuality } from '../src/services/imageQuality.service.js';
import { prisma } from '../src/config/prisma.js';
import {
  app,
  auth,
  buildPdf,
  registerAndLogin,
  resetDatabase,
  waitForJob,
} from './helpers.js';

const classifyMock = vi.mocked(classifyDocument);
const extractMock = vi.mocked(extractDocument);

function createSyntheticTestImages(dir: string): { sharpPath: string; blurryPath: string } {
  const sharpPath = path.join(dir, 'sharp-invoice.png');
  const blurryPath = path.join(dir, 'blurry-invoice.png');
  const script = [
    'import cv2, numpy as np, sys',
    'img = np.full((600, 800, 3), 255, dtype=np.uint8)',
    'lines = ["TAX INVOICE", "Invoice No: INV-2026-001", "Vendor: ABC Technologies", "Qty: 10  Unit Price: 500", "Subtotal: 5000", "Tax 18%: 900", "Grand Total: 5900"]',
    'for i, line in enumerate(lines):',
    '    cv2.putText(img, line, (40, 80 + i * 70), cv2.FONT_HERSHEY_SIMPLEX, 1.0, (0, 0, 0), 2)',
    'cv2.imwrite(sys.argv[1], img)',
    'blur = cv2.GaussianBlur(img, (31, 31), 15)',
    'cv2.imwrite(sys.argv[2], blur)',
  ].join('\n');
  execFileSync('python', ['-c', script, sharpPath, blurryPath]);
  return { sharpPath, blurryPath };
}

function validInvoiceResult(overrides?: {
  total?: string;
  taxAmount?: string;
  taxPercent?: string;
  discount?: string | null;
  subtotal?: string;
  lineTotal?: number;
  lineItems?: Array<{
    description: string;
    quantity: number | null;
    unitPrice: number | null;
    taxPercent: number | null;
    taxAmount: number | null;
    discount: number | null;
    lineTotal: number | null;
  }>;
}) {
  return {
    fields: [
      { key: 'invoice_number', value: 'INV-2026-001', confidence: 98, evidence: 'INV-2026-001', page: 1 },
      { key: 'issue_date', value: '2026-12-01', confidence: 97, evidence: '2026-12-01', page: 1 },
      { key: 'due_date', value: '2026-12-10', confidence: 96, evidence: '2026-12-10', page: 1 },
      { key: 'payment_terms', value: 'Net 10', confidence: 78, evidence: 'Net 10', page: 1 },
      { key: 'vendor_name', value: 'ABC Technologies', confidence: 98, evidence: 'ABC Technologies', page: 1 },
      { key: 'vendor_tax_id', value: '27AABCN1234F1Z5', confidence: 96, evidence: '27AABCN1234F1Z5', page: 1 },
      { key: 'buyer_name', value: 'Eternals Corp', confidence: 97, evidence: 'Eternals Corp', page: 1 },
      { key: 'currency', value: 'INR', confidence: 82, evidence: 'INR', page: 1 },
      { key: 'quantity', value: '10', confidence: 97, evidence: '10', page: 1 },
      { key: 'unit_price', value: '₹500.00', confidence: 97, evidence: '₹500.00', page: 1 },
      { key: 'discount', value: overrides?.discount === undefined ? null : overrides.discount, confidence: 96, evidence: null, page: 1 },
      { key: 'subtotal', value: overrides?.subtotal ?? '₹5,000.00', confidence: 97, evidence: '₹5,000.00', page: 1 },
      { key: 'tax_percent', value: overrides?.taxPercent ?? '18%', confidence: 96, evidence: '18%', page: 1 },
      { key: 'tax_amount', value: overrides?.taxAmount ?? '₹900.00', confidence: 97, evidence: '₹900.00', page: 1 },
      { key: 'total_amount', value: overrides?.total ?? '₹5,900.00', confidence: 98, evidence: '₹5,900.00', page: 1 },
    ],
    lineItems: overrides?.lineItems ?? [
      {
        description: 'Cloud Extraction License',
        quantity: 10,
        unitPrice: 500,
        taxPercent: 18,
        taxAmount: 900,
        discount: null,
        lineTotal: overrides?.lineTotal ?? 5000,
      },
    ],
    missingFields: [],
    suspiciousValues: [] as Array<{ field: string; issue: string }>,
    summary: 'Tax invoice from ABC Technologies totaling ₹5,900.00.',
  };
}

beforeEach(async () => {
  await resetDatabase();
  classifyMock.mockReset();
  extractMock.mockReset();
});

describe('Invoice mathematical validation engine', () => {
  it('validates item calculation, subtotal, tax %, discount, and grand total', () => {
    const outcome = validateFields({
      documentType: 'Invoice',
      fields: [
        { key: 'invoice_number', value: 'INV-100', confidence: 98, evidence: null, page: 1 },
        { key: 'issue_date', value: '2026-12-01', confidence: 97, evidence: null, page: 1 },
        { key: 'vendor_name', value: 'ABC Corp', confidence: 99, evidence: null, page: 1 },
        { key: 'buyer_name', value: 'XYZ Ltd', confidence: 98, evidence: null, page: 1 },
        { key: 'discount', value: '₹100.00', confidence: 96, evidence: null, page: 1 },
        { key: 'subtotal', value: '₹2,000.00', confidence: 97, evidence: null, page: 1 },
        { key: 'tax_percent', value: '10%', confidence: 97, evidence: null, page: 1 },
        { key: 'tax_amount', value: '₹200.00', confidence: 97, evidence: null, page: 1 },
        { key: 'total_amount', value: '₹2,100.00', confidence: 98, evidence: null, page: 1 },
      ],
      lineItems: [
        { description: 'Widget A', quantity: 2, unitPrice: 500, taxPercent: null, taxAmount: null, discount: null, lineTotal: 1000 },
        { description: 'Widget B', quantity: 4, unitPrice: 250, taxPercent: null, taxAmount: null, discount: null, lineTotal: 1000 },
      ],
      suspiciousValues: [],
      confidenceThreshold: 92,
    });

    expect(outcome.mathValidation?.applicable).toBe(true);
    expect(outcome.mathValidation?.passed).toBe(true);
    expect(outcome.mathValidation?.checks.length).toBeGreaterThanOrEqual(4);
    expect(outcome.documentStatus).toBe('completed');
    expect(outcome.flaggedCount).toBe(0);
  });

  it('recognizes tax-inclusive invoice pricing cleanly without false mismatch', () => {
    const outcome = validateFields({
      documentType: 'Invoice',
      fields: [
        { key: 'invoice_number', value: 'INV-INC-1', confidence: 98, evidence: null, page: 1 },
        { key: 'issue_date', value: '2026-12-01', confidence: 97, evidence: null, page: 1 },
        { key: 'vendor_name', value: 'Retail Shop', confidence: 99, evidence: null, page: 1 },
        { key: 'buyer_name', value: 'Buyer', confidence: 97, evidence: null, page: 1 },
        { key: 'subtotal', value: '₹1,180.00', confidence: 97, evidence: null, page: 1 },
        { key: 'tax_percent', value: '18%', confidence: 97, evidence: null, page: 1 },
        { key: 'tax_amount', value: '₹180.00', confidence: 97, evidence: null, page: 1 },
        { key: 'total_amount', value: '₹1,180.00', confidence: 98, evidence: null, page: 1 },
      ],
      suspiciousValues: [],
      confidenceThreshold: 92,
    });

    expect(outcome.mathValidation?.passed).toBe(true);
    expect(outcome.mathValidation?.taxInclusive).toBe(true);
    expect(outcome.documentStatus).toBe('completed');
  });

  it('flags exact failing calculation when line item or grand total does not match', () => {
    const outcome = validateFields({
      documentType: 'Invoice',
      fields: validInvoiceResult({ total: '₹6,500.00', lineTotal: 5200 }).fields,
      lineItems: validInvoiceResult({ lineTotal: 5200 }).lineItems,
      suspiciousValues: [],
      confidenceThreshold: 92,
    });

    expect(outcome.mathValidation?.passed).toBe(false);
    expect(outcome.mathValidation?.failedCount).toBeGreaterThanOrEqual(2);
    expect(outcome.fields.find((f) => f.fieldKey === 'total_amount')?.status).toBe('error');
    expect(outcome.fields.find((f) => f.fieldKey === 'subtotal')?.status).toBe('error');
    // Unrelated valid fields are NOT blocked/flagged.
    expect(outcome.fields.find((f) => f.fieldKey === 'invoice_number')?.status).toBe('validated');
    expect(outcome.fields.find((f) => f.fieldKey === 'vendor_name')?.status).toBe('validated');
  });

  it('does not escalate non-critical optional metadata with moderate confidence', () => {
    const outcome = validateFields({
      documentType: 'Invoice',
      fields: validInvoiceResult().fields, // payment_terms=78%, currency=82%, due_date in past
      lineItems: validInvoiceResult().lineItems,
      suspiciousValues: [],
      confidenceThreshold: 92,
      now: new Date('2026-12-22T00:00:00Z'),
    });

    expect(outcome.flaggedCount).toBe(0);
    expect(outcome.verification).toBe('passed');
    expect(outcome.documentStatus).toBe('completed');
  });
});

describe('OpenCV image quality and blur detection', () => {
  it('passes sharp invoice images and flags blurry images with Laplacian variance', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'eternals-imgq-'));
    try {
      const { sharpPath, blurryPath } = createSyntheticTestImages(tmpDir);
      const sharpReport = await analyzeImageQuality(sharpPath);
      const blurryReport = await analyzeImageQuality(blurryPath);

      expect(sharpReport.status).toBe('good');
      expect(sharpReport.needsReview).toBe(false);
      expect(sharpReport.blurScore).toBeGreaterThan(80);

      expect(blurryReport.needsReview).toBe(true);
      expect(blurryReport.status).not.toBe('good');
      expect(blurryReport.blurScore).toBeLessThan(sharpReport.blurScore!);
      expect(blurryReport.summary).toContain('Image quality is insufficient for reliable extraction');
      expect(blurryReport.issues.some((i) => i.code === 'blur')).toBe(true);
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });
});

describe('End-to-end intelligent workflow, review correction, and CSV/Excel exports', () => {
  it('1. Clear invoice with valid math progresses automatically to Final Verification without human review', async () => {
    const { token } = await registerAndLogin();
    classifyMock.mockResolvedValueOnce({
      documentType: 'Invoice',
      vendor: 'ABC Technologies',
      documentNumber: 'INV-2026-001',
      confidence: 97,
      language: 'en',
      summary: 'Tax invoice',
    });
    extractMock.mockResolvedValueOnce(validInvoiceResult());

    const pdf = buildPdf('TAX INVOICE Invoice No: INV-2026-001 Bill To: Eternals Corp Subtotal 5000 GST 900 Grand Total 5900');
    const upload = await request(app)
      .post('/api/documents/upload')
      .set(auth(token))
      .attach('files', pdf, { filename: 'clear-invoice.pdf', contentType: 'application/pdf' });
    expect(upload.status).toBe(201);
    const { document, jobId } = upload.body.uploaded[0];
    await waitForJob(jobId);

    const docRes = await request(app).get(`/api/documents/${document.id}`).set(auth(token));
    expect(docRes.body.status).toBe('verified');
    expect(docRes.body.workflowState).toBe('APPROVED');
    expect(docRes.body.humanReviewRequired).toBe(false);

    const extRes = await request(app).get(`/api/documents/${document.id}/extraction`).set(auth(token));
    expect(extRes.status).toBe(200);
    expect(extRes.body.mathValidation.passed).toBe(true);
    expect(extRes.body.lineItems).toHaveLength(1);
    expect(extRes.body.humanReviewRequired).toBe(false);

    // CSV export
    const csvRes = await request(app).get(`/api/documents/${document.id}/export?format=csv`).set(auth(token));
    expect(csvRes.status).toBe(200);
    expect(csvRes.headers['content-type']).toContain('text/csv');
    expect(csvRes.text).toContain('INV-2026-001');
    expect(csvRes.text).toContain('Cloud Extraction License');
    expect(csvRes.text).toContain('Grand Total');

    // Excel (.xlsx) export — verify valid OOXML workbook + numeric cells
    const xlsxRes = await request(app)
      .get(`/api/documents/${document.id}/export?format=xlsx`)
      .set(auth(token))
      .buffer(true)
      .parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      });
    expect(xlsxRes.status).toBe(200);
    expect(xlsxRes.headers['content-type']).toContain('spreadsheetml.sheet');

    const zip = await JSZip.loadAsync(xlsxRes.body as Buffer);
    expect(zip.file('xl/workbook.xml')).toBeTruthy();
    expect(zip.file('xl/worksheets/sheet1.xml')).toBeTruthy();
    expect(zip.file('xl/worksheets/sheet2.xml')).toBeTruthy(); // Invoice Line Items
    expect(zip.file('xl/worksheets/sheet3.xml')).toBeTruthy(); // Math Validation
    const sheet1 = await zip.file('xl/worksheets/sheet1.xml')!.async('string');
    expect(sheet1).toContain('INV-2026-001');
    expect(sheet1).toContain('t="n"');
    expect(sheet1).toContain('<v>5900</v>');

    // Bulk export endpoint
    const bulkRes = await request(app)
      .post('/api/documents/export')
      .set(auth(token))
      .send({ ids: [document.id], format: 'csv' });
    expect(bulkRes.status).toBe(200);
    expect(bulkRes.text).toContain('INV-2026-001');
  });

  it('2. Invoice with wrong grand total goes to Human Verification and revalidates after reviewer correction', async () => {
    const { token } = await registerAndLogin();
    classifyMock.mockResolvedValueOnce({
      documentType: 'Invoice',
      vendor: 'ABC Technologies',
      documentNumber: 'INV-2026-001',
      confidence: 97,
      language: 'en',
      summary: 'Tax invoice',
    });
    extractMock.mockResolvedValueOnce(validInvoiceResult({ total: '₹6,500.00' }));

    const pdf = buildPdf('TAX INVOICE Invoice No: INV-2026-001 Bill To: Eternals Corp Subtotal 5000 GST 900 Grand Total 6500');
    const upload = await request(app)
      .post('/api/documents/upload')
      .set(auth(token))
      .attach('files', pdf, { filename: 'bad-math.pdf', contentType: 'application/pdf' });
    const { document, jobId } = upload.body.uploaded[0];
    await waitForJob(jobId);

    const docBefore = await request(app).get(`/api/documents/${document.id}`).set(auth(token));
    expect(docBefore.body.status).toBe('pending_review');
    expect(docBefore.body.humanReviewRequired).toBe(true);

    const reviews = await request(app).get('/api/reviews').set(auth(token));
    expect(reviews.body).toHaveLength(1);
    expect(reviews.body[0].mathValidation.passed).toBe(false);
    // Only the mismatched field is flagged.
    expect(reviews.body[0].flags.map((f: { fieldId: string }) => f.fieldId)).toEqual(['total_amount']);

    // Reviewer corrects Grand Total to match Subtotal + Tax.
    const corrected = await request(app)
      .post(`/api/documents/${document.id}/review/fields/total_amount/correct`)
      .set(auth(token))
      .send({ value: '₹5,900.00', reason: 'Confirmed ₹5,900.00 on page 1 scan.' });
    expect(corrected.status).toBe(200);
    expect(corrected.body.finalized).toBe(true);
    expect(corrected.body.workflowState).toBe('APPROVED');

    const extAfter = await request(app).get(`/api/documents/${document.id}/extraction`).set(auth(token));
    expect(extAfter.body.mathValidation.passed).toBe(true);
    expect(extAfter.body.humanReviewRequired).toBe(true);
    expect(extAfter.body.workflowState).toBe('APPROVED');
    const totalField = extAfter.body.fields.find((f: { id: string }) => f.id === 'total_amount');
    expect(totalField.originalValue).toBe('₹6,500.00');
    expect(totalField.value).toBe('₹5,900.00');
  });

  it('3. Blurry invoice image is preserved and escalated to Human Verification (not rejected)', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'eternals-blur-e2e-'));
    try {
      const { blurryPath } = createSyntheticTestImages(tmpDir);
      const blurryBuf = await fs.readFile(blurryPath);
      const { token } = await registerAndLogin();
      classifyMock.mockResolvedValueOnce({
        documentType: 'Invoice',
        vendor: 'ABC Technologies',
        documentNumber: 'INV-2026-001',
        confidence: 95,
        language: 'en',
        summary: 'Blurry invoice',
      });
      extractMock.mockResolvedValueOnce(validInvoiceResult());

      const upload = await request(app)
        .post('/api/documents/upload')
        .set(auth(token))
        .attach('files', blurryBuf, { filename: 'blurry.png', contentType: 'image/png' });
      expect(upload.status).toBe(201);
      const { document, jobId } = upload.body.uploaded[0];
      await waitForJob(jobId);

      const docRes = await request(app).get(`/api/documents/${document.id}`).set(auth(token));
      expect(docRes.body.status).toBe('pending_review');
      expect(docRes.body.imageQualityNeedsReview).toBe(true);
      expect(docRes.body.humanReviewRequired).toBe(true);

      // Finalize blocked until reviewer confirms the image quality warning.
      const blockedFinalize = await request(app).post(`/api/documents/${document.id}/review/finalize`).set(auth(token));
      expect(blockedFinalize.status).toBe(409);

      // Reviewer inspects original image and confirms it is legible.
      const confirm = await request(app)
        .post(`/api/documents/${document.id}/review/image-quality/approve`)
        .set(auth(token))
        .send({ comments: 'All numbers legible on zoomed inspection.' });
      expect(confirm.status).toBe(200);
      expect(confirm.body.finalized).toBe(true);
      expect(confirm.body.workflowState).toBe('APPROVED');

      expect(await prisma.document.count({ where: { id: document.id } })).toBe(1);
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });

  it('4. Clear non-invoice document with reliable extraction progresses automatically', async () => {
    const { token } = await registerAndLogin();
    classifyMock.mockResolvedValueOnce({
      documentType: 'Certificate',
      vendor: 'Meridian Academy',
      documentNumber: 'CERT-2026-99',
      confidence: 97,
      language: 'en',
      summary: 'Completion certificate',
    });
    extractMock.mockResolvedValueOnce({
      fields: [
        { key: 'certificate_title', value: 'Cloud Engineering Certificate', confidence: 98, evidence: null, page: 1 },
        { key: 'certificate_number', value: 'CERT-2026-99', confidence: 97, evidence: null, page: 1 },
        { key: 'issue_date', value: '2026-06-01', confidence: 96, evidence: null, page: 1 },
        { key: 'expiry_date', value: null, confidence: 0, evidence: null, page: 1 },
        { key: 'status', value: 'Active', confidence: 80, evidence: null, page: 1 },
        { key: 'holder_name', value: 'Aarav Patel', confidence: 98, evidence: null, page: 1 },
        { key: 'qualification', value: 'Cloud Engineering', confidence: 85, evidence: null, page: 1 },
        { key: 'registration_number', value: null, confidence: 0, evidence: null, page: 1 },
        { key: 'issuing_authority', value: 'Meridian Academy', confidence: 96, evidence: null, page: 1 },
        { key: 'jurisdiction', value: 'India', confidence: 76, evidence: null, page: 1 },
        { key: 'verification_details', value: 'Signed', confidence: 75, evidence: null, page: 1 },
      ],
      missingFields: ['expiry_date', 'registration_number'],
      suspiciousValues: [],
      summary: 'Certificate issued to Aarav Patel.',
    });

    const pdf = buildPdf('Certificate of Completion awarded to Aarav Patel Certificate Number CERT-2026-99 Issued by Meridian Academy');
    const upload = await request(app)
      .post('/api/documents/upload')
      .set(auth(token))
      .attach('files', pdf, { filename: 'cert-auto.pdf', contentType: 'application/pdf' });
    const { document, jobId } = upload.body.uploaded[0];
    await waitForJob(jobId);

    const docRes = await request(app).get(`/api/documents/${document.id}`).set(auth(token));
    expect(docRes.body.status).toBe('verified');
    expect(docRes.body.workflowState).toBe('APPROVED');
    expect(docRes.body.humanReviewRequired).toBe(false);
  });

  it('5. Refresh reads latest DB state without creating duplicate documents or jobs', async () => {
    const { token, user } = await registerAndLogin();
    classifyMock.mockResolvedValueOnce({
      documentType: 'Invoice',
      vendor: 'ABC Technologies',
      documentNumber: 'INV-2026-001',
      confidence: 97,
      language: 'en',
      summary: 'Tax invoice',
    });
    extractMock.mockResolvedValueOnce(validInvoiceResult());

    const pdf = buildPdf('TAX INVOICE Invoice No: INV-2026-001 Bill To: Eternals Corp Subtotal 5000 GST 900 Grand Total 5900');
    const upload = await request(app)
      .post('/api/documents/upload')
      .set(auth(token))
      .attach('files', pdf, { filename: 'refresh-test.pdf', contentType: 'application/pdf' });
    const { document, jobId } = upload.body.uploaded[0];
    await waitForJob(jobId);

    // Repeated refresh calls
    for (let i = 0; i < 3; i += 1) {
      const list = await request(app).get('/api/documents/all').set(auth(token));
      const pipe = await request(app).get(`/api/documents/${document.id}/pipeline`).set(auth(token));
      const ext = await request(app).get(`/api/documents/${document.id}/extraction`).set(auth(token));
      expect(list.status).toBe(200);
      expect(list.body).toHaveLength(1);
      expect(pipe.status).toBe(200);
      expect(ext.status).toBe(200);
    }

    expect(await prisma.document.count({ where: { userId: user.id } })).toBe(1);
    expect(await prisma.processingJob.count({ where: { userId: user.id } })).toBe(1);
  });

  it('6. Sensitive information escalates for authorized Human Verification and blocks unverified export', async () => {
    const { token } = await registerAndLogin();
    classifyMock.mockResolvedValueOnce({
      documentType: 'Identity Document',
      vendor: 'Government Authority',
      documentNumber: 'ID-998877',
      confidence: 97,
      language: 'en',
      summary: 'Identity document',
    });
    extractMock.mockResolvedValueOnce({
      fields: [
        { key: 'document_number', value: 'ID-998877', confidence: 98, evidence: null, page: 1 },
        { key: 'id_type', value: 'Passport', confidence: 96, evidence: null, page: 1 },
        { key: 'holder_name', value: 'Priya Nair', confidence: 98, evidence: null, page: 1 },
        { key: 'date_of_birth', value: '1995-04-12', confidence: 97, evidence: null, page: 1 },
        { key: 'nationality', value: 'Indian', confidence: 95, evidence: null, page: 1 },
        { key: 'issuing_authority', value: 'Government of India', confidence: 96, evidence: null, page: 1 },
        { key: 'issue_date', value: '2022-01-10', confidence: 96, evidence: null, page: 1 },
        { key: 'expiry_date', value: '2032-01-10', confidence: 96, evidence: null, page: 1 },
      ],
      missingFields: [],
      suspiciousValues: [],
      summary: 'Passport issued to Priya Nair.',
    });

    const pdf = buildPdf('PASSPORT Date of Birth 1995-04-12 Nationality Indian Passport No ID-998877');
    const upload = await request(app)
      .post('/api/documents/upload')
      .set(auth(token))
      .attach('files', pdf, { filename: 'passport.pdf', contentType: 'application/pdf' });
    const { document, jobId } = upload.body.uploaded[0];
    await waitForJob(jobId);

    // Must escalate to Human Verification even with high extraction confidence!
    const docRes = await request(app).get(`/api/documents/${document.id}`).set(auth(token));
    expect(docRes.body.status).toBe('pending_review');
    expect(docRes.body.humanReviewRequired).toBe(true);

    // Unverified document MUST be blocked from CSV/Excel export (409).
    const blockedCsv = await request(app).get(`/api/documents/${document.id}/export?format=csv`).set(auth(token));
    expect(blockedCsv.status).toBe(409);
    const blockedBulk = await request(app).post('/api/documents/export').set(auth(token)).send({ ids: [document.id], format: 'xlsx' });
    expect(blockedBulk.status).toBe(409);

    // Authorized reviewer approves sensitive fields -> now Final Verification & export unlock!
    await request(app)
      .post(`/api/documents/${document.id}/review/fields/document_number/approve`)
      .set(auth(token))
      .send({ comments: 'Authorized ID verification.' });
    const done = await request(app)
      .post(`/api/documents/${document.id}/review/fields/date_of_birth/approve`)
      .set(auth(token))
      .send({ comments: 'DOB authorized.' });
    expect(done.status).toBe(200);
    expect(done.body.finalized).toBe(true);
    expect(done.body.workflowState).toBe('APPROVED');

    const allowedCsv = await request(app).get(`/api/documents/${document.id}/export?format=csv`).set(auth(token));
    expect(allowedCsv.status).toBe(200);
    expect(allowedCsv.text).toContain('ID-998877');
  });

  it('7. Disabling sensitive approval allows clear sensitive document to auto-progress', async () => {
    const { token } = await registerAndLogin();
    await request(app)
      .patch('/api/settings')
      .set(auth(token))
      .send({ processing: { requireSensitiveApproval: false } });

    classifyMock.mockResolvedValueOnce({
      documentType: 'Identity Document',
      vendor: 'Government Authority',
      documentNumber: 'ID-112233',
      confidence: 97,
      language: 'en',
      summary: 'Identity document',
    });
    extractMock.mockResolvedValueOnce({
      fields: [
        { key: 'document_number', value: 'ID-112233', confidence: 98, evidence: null, page: 1 },
        { key: 'id_type', value: 'Passport', confidence: 96, evidence: null, page: 1 },
        { key: 'holder_name', value: 'Rohan Das', confidence: 98, evidence: null, page: 1 },
        { key: 'date_of_birth', value: '1994-07-19', confidence: 97, evidence: null, page: 1 },
        { key: 'nationality', value: 'Indian', confidence: 95, evidence: null, page: 1 },
        { key: 'issuing_authority', value: 'Government of India', confidence: 96, evidence: null, page: 1 },
        { key: 'issue_date', value: '2022-01-10', confidence: 96, evidence: null, page: 1 },
        { key: 'expiry_date', value: '2032-01-10', confidence: 96, evidence: null, page: 1 },
      ],
      missingFields: [],
      suspiciousValues: [],
      summary: 'Passport issued to Rohan Das.',
    });

    const pdf = buildPdf('PASSPORT Date of Birth 1994-07-19 Nationality Indian Passport No ID-112233');
    const upload = await request(app)
      .post('/api/documents/upload')
      .set(auth(token))
      .attach('files', pdf, { filename: 'passport-auto.pdf', contentType: 'application/pdf' });
    const { document, jobId } = upload.body.uploaded[0];
    await waitForJob(jobId);

    const docRes = await request(app).get(`/api/documents/${document.id}`).set(auth(token));
    expect(docRes.body.status).toBe('verified');
    expect(docRes.body.workflowState).toBe('APPROVED');
    expect(docRes.body.humanReviewRequired).toBe(false);
  });
});
