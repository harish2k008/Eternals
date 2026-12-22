import JSZip from 'jszip';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/services/gemini.service.js', () => ({
  classifyDocument: vi.fn(),
  extractDocument: vi.fn(),
  transcribeDocumentImage: vi.fn(async () => ({
    containsHandwriting: false,
    transcribedText: null,
    handwritingUncertainty: [],
  })),
  isGeminiConfigured: vi.fn(() => true),
  getGeminiModel: vi.fn(() => 'gemini-test-model'),
  getGeminiFallbackModel: vi.fn(() => 'gemini-fallback-test-model'),
}));

import { classifyDocument, extractDocument } from '../src/services/gemini.service.js';
import { prisma } from '../src/config/prisma.js';
import {
  maskAadhaar,
  maskAccountNumber,
  maskDocumentNumber,
  maskPan,
  maskPassport,
  maskSensitiveFieldValue,
  maskSensitiveText,
  sanitizeLogMeta,
} from '../src/utils/masking.js';
import { app, auth, buildPdf, registerAndLogin, resetDatabase, waitForJob } from './helpers.js';

const classifyMock = vi.mocked(classifyDocument);
const extractMock = vi.mocked(extractDocument);

beforeEach(async () => {
  await resetDatabase();
  classifyMock.mockReset();
  extractMock.mockReset();
});

describe('Document-type-aware masking utilities (unit)', () => {
  it('masks Aadhaar numbers with spaces, hyphens, or contiguous digits in identity context', () => {
    expect(maskAadhaar('1234 5678 9012')).toBe('**** **** 9012');
    expect(maskAadhaar('1234-5678-9012')).toBe('****-****-9012');
    expect(maskAadhaar('123456789012')).toBe('**** **** 9012');
    expect(maskSensitiveText('Aadhaar Number: 1234 5678 9012')).toBe('Aadhaar Number: **** **** 9012');
    expect(maskSensitiveText('UIDAI: 1234-5678-9012')).toBe('UIDAI: ****-****-9012');
    expect(maskSensitiveText('Aadhaar: 123456789012')).toBe('Aadhaar: **** **** 9012');
    expect(
      maskSensitiveFieldValue('document_number', '123456789012', 'Identity Document'),
    ).toBe('**** **** 9012');
  });

  it('masks PAN, Passport, Bank Account, SSN, Voter ID, and Driving License without masking GSTIN or ordinary numbers', () => {
    // PAN masked, GSTIN untouched
    expect(maskPan('ABCDE1234F')).toBe('******234F');
    expect(maskSensitiveText('PAN: ABCDE1234F, GSTIN: 27AABCN1234F1Z5')).toBe(
      'PAN: ******234F, GSTIN: 27AABCN1234F1Z5',
    );
    expect(maskSensitiveFieldValue('vendor_tax_id', '27AABCN1234F1Z5', 'Invoice')).toBe(
      '27AABCN1234F1Z5',
    );

    // Passport
    expect(maskPassport('K1234567')).toBe('****4567');
    expect(maskSensitiveText('Passport No: K1234567')).toBe('Passport No: ****4567');

    // Bank account
    expect(maskAccountNumber('123456789012')).toBe('********9012');
    expect(maskAccountNumber('0012-3456-7890')).toBe('****-****-7890');
    expect(maskSensitiveFieldValue('account_number', '00123456789012', 'Bank Statement')).toBe(
      '**********9012',
    );
    expect(maskSensitiveText('Account No: 98765432101234')).toBe('Account No: **********1234');

    // SSN, Voter ID, Driving License
    expect(maskSensitiveText('SSN 123-45-6789')).toBe('SSN ***-**-6789');
    expect(maskSensitiveText('Voter ID: ABC1234567')).toBe('Voter ID: ******4567');
    expect(maskSensitiveText('DL No: MH1420110012345')).toBe('DL No: ***********2345');

    // Ordinary business values remain untouched
    expect(maskDocumentNumber('Invoice', 'INV-2026-0001')).toBe('INV-2026-0001');
    expect(maskDocumentNumber('Certificate', 'CERT-2026-100')).toBe('CERT-2026-100');
    expect(maskDocumentNumber('Purchase Order', 'PO-998877')).toBe('PO-998877');
    expect(maskSensitiveText('Total ₹2,45,000.00 due 30 July 2025, tel 9876543210')).toBe(
      'Total ₹2,45,000.00 due 30 July 2025, tel 9876543210',
    );
  });

  it('sanitizes sensitive identifiers and secrets in log metadata', () => {
    const cleaned = sanitizeLogMeta({
      note: 'User Aadhaar 1234 5678 9012 and PAN ABCDE1234F',
      password: 'super-secret-password',
      apiKey: 'AIza1234567890',
      nested: { account: 'Account No: 112233445566' },
    }) as Record<string, unknown>;
    expect(cleaned.note).toBe('User Aadhaar **** **** 9012 and PAN ******234F');
    expect(cleaned.password).toBe('[REDACTED]');
    expect(cleaned.apiKey).toBe('[REDACTED]');
    expect((cleaned.nested as { account: string }).account).toBe('Account No: ********5566');
  });
});

describe('End-to-end sensitive-data masking across APIs, reviews, notifications, and exports', () => {
  it('masks Aadhaar across Documents, Search, Review, Extraction, Validation, Notifications, Analytics, and CSV/Excel exports while preserving DB originals', async () => {
    const owner = await registerAndLogin('aadhaar-owner@example.com', 'Owner');
    const intruder = await registerAndLogin('aadhaar-intruder@example.com', 'Intruder');

    const FULL_AADHAAR = '1234 5678 9012';
    const MASKED_AADHAAR = '**** **** 9012';

    classifyMock.mockResolvedValueOnce({
      documentType: 'Identity Document',
      vendor: 'UIDAI',
      documentNumber: FULL_AADHAAR,
      confidence: 98,
      language: 'en',
      summary: `Aadhaar card issued for ${FULL_AADHAAR}`,
    });
    extractMock.mockResolvedValue({
      fields: [
        {
          key: 'document_number',
          value: FULL_AADHAAR,
          confidence: 98,
          evidence: `Your Aadhaar No. ${FULL_AADHAAR}`,
          page: 1,
        },
        { key: 'id_type', value: 'Aadhaar', confidence: 98, evidence: 'Aadhaar Card', page: 1 },
        { key: 'holder_name', value: 'Aarav Kumar', confidence: 98, evidence: 'Aarav Kumar', page: 1 },
        { key: 'date_of_birth', value: '1998-05-12', confidence: 96, evidence: 'DOB: 12/05/1998', page: 1 },
      ],
      missingFields: [],
      suspiciousValues: [],
      summary: `Aadhaar card for Aarav Kumar with number ${FULL_AADHAAR}.`,
      transcribedText: `Government of India\nAadhaar\nAarav Kumar\n${FULL_AADHAAR}`,
      rawOutput: { transcribedText: `Aadhaar ${FULL_AADHAAR}` },
    });

    const up = await request(app)
      .post('/api/documents/upload')
      .set(auth(owner.token))
      .attach('files', buildPdf(`Government of India Aadhaar ${FULL_AADHAAR} Aarav Kumar`), {
        filename: 'aadhaar-card.pdf',
        contentType: 'application/pdf',
      });
    expect(up.status).toBe(201);
    const { document, jobId } = up.body.uploaded[0];
    await waitForJob(jobId);

    // 1. Original DB record is preserved intact (never overwritten with asterisks).
    const rawDbDoc = await prisma.document.findUniqueOrThrow({ where: { id: document.id } });
    expect(rawDbDoc.documentNumber).toBe(FULL_AADHAAR);
    const rawDbField = await prisma.extractedField.findFirstOrThrow({
      where: { extraction: { documentId: document.id }, fieldKey: 'document_number' },
    });
    expect(rawDbField.value).toBe(FULL_AADHAAR);

    // 2. Documents API & Search return masked documentNumber only.
    const docRes = await request(app).get(`/api/documents/${document.id}`).set(auth(owner.token));
    expect(docRes.status).toBe(200);
    expect(docRes.body.documentNumber).toBe(MASKED_AADHAAR);
    expect(JSON.stringify(docRes.body)).not.toContain(FULL_AADHAAR);

    const searchRes = await request(app).get('/api/documents?search=aadhaar').set(auth(owner.token));
    expect(searchRes.body.items[0].documentNumber).toBe(MASKED_AADHAAR);
    expect(JSON.stringify(searchRes.body)).not.toContain(FULL_AADHAAR);

    // 3. Human Verification queue masks extractedValue, evidence, summary, and audit notes.
    const reviewRes = await request(app).get('/api/reviews').set(auth(owner.token));
    expect(reviewRes.status).toBe(200);
    expect(reviewRes.body).toHaveLength(1);
    const idFlag = reviewRes.body[0].flags.find((f: { fieldId: string }) => f.fieldId === 'document_number');
    expect(idFlag.extractedValue).toBe(MASKED_AADHAAR);
    expect(idFlag.isMasked).toBe(true);
    expect(JSON.stringify(reviewRes.body)).not.toContain(FULL_AADHAAR);

    // 4. Extraction & Validation APIs mask values, evidence, rawText, summary, and rawOutput.
    const extRes = await request(app).get(`/api/documents/${document.id}/extraction`).set(auth(owner.token));
    expect(extRes.status).toBe(200);
    expect(extRes.body.fields.find((f: { id: string }) => f.id === 'document_number').value).toBe(
      MASKED_AADHAAR,
    );
    expect(JSON.stringify(extRes.body)).not.toContain(FULL_AADHAAR);

    const valRes = await request(app).get(`/api/documents/${document.id}/validation`).set(auth(owner.token));
    expect(valRes.status).toBe(200);
    expect(JSON.stringify(valRes.body)).not.toContain(FULL_AADHAAR);

    // 5. Submitting masked placeholder back to PATCH field must NOT overwrite original DB value.
    await request(app)
      .patch(`/api/documents/${document.id}/extraction/fields`)
      .set(auth(owner.token))
      .send({ fieldId: 'document_number', value: MASKED_AADHAAR });
    const stillIntactField = await prisma.extractedField.findFirstOrThrow({
      where: { extraction: { documentId: document.id }, fieldKey: 'document_number' },
    });
    expect(stillIntactField.value).toBe(FULL_AADHAAR);

    // 6. Unauthorized user cannot access document, extraction, review, or export.
    expect((await request(app).get(`/api/documents/${document.id}`).set(auth(intruder.token))).status).toBe(404);
    expect((await request(app).get(`/api/documents/${document.id}/extraction`).set(auth(intruder.token))).status).toBe(404);
    expect((await request(app).get(`/api/documents/${document.id}/export?format=csv`).set(auth(intruder.token))).status).toBe(404);

    // 7. Notifications / Activities never expose full Aadhaar.
    const activitiesRes = await request(app).get('/api/activities').set(auth(owner.token));
    expect(JSON.stringify(activitiesRes.body)).not.toContain(FULL_AADHAAR);

    // 8. Approve the Identity Document in Human Verification, then verify CSV & Excel exports mask Aadhaar.
    const approveRes = await request(app)
      .post(`/api/documents/${document.id}/review`)
      .set(auth(owner.token))
      .send({ decision: 'approved', comments: 'Verified identity card.' });
    expect(approveRes.status).toBe(200);
    expect(approveRes.body.workflowState).toBe('APPROVED');

    const csvRes = await request(app)
      .get(`/api/documents/${document.id}/export?format=csv`)
      .set(auth(owner.token));
    expect(csvRes.status).toBe(200);
    expect(csvRes.text).toContain(MASKED_AADHAAR);
    expect(csvRes.text).not.toContain(FULL_AADHAAR);

    const xlsxRes = await request(app)
      .get(`/api/documents/${document.id}/export?format=xlsx`)
      .set(auth(owner.token))
      .buffer(true)
      .parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      });
    expect(xlsxRes.status).toBe(200);
    const zip = await JSZip.loadAsync(xlsxRes.body as Buffer);
    const sheet1 = await zip.file('xl/worksheets/sheet1.xml')!.async('string');
    expect(sheet1).toContain(MASKED_AADHAAR);
    expect(sheet1).not.toContain(FULL_AADHAAR);

    // 9. Analytics duplicate cluster names never expose full Aadhaar.
    await prisma.auditLog.create({
      data: {
        userId: owner.user.id,
        documentId: document.id,
        action: 'duplicate.detected',
        title: 'Exact duplicate detected',
        detail: `Duplicate of ${FULL_AADHAAR}`,
        metadata: { similarity: 100, verdict: 'exact', otherDocumentName: 'copy.pdf' },
      },
    });
    const analyticsRes = await request(app).get('/api/analytics/overview').set(auth(owner.token));
    expect(JSON.stringify(analyticsRes.body)).toContain(MASKED_AADHAAR);
    expect(JSON.stringify(analyticsRes.body)).not.toContain(FULL_AADHAAR);
  });

  it('does NOT mask ordinary Invoice numbers, GSTINs, or amounts', async () => {
    const { token } = await registerAndLogin('inv-unmasked@example.com', 'Invoice User');
    classifyMock.mockResolvedValueOnce({
      documentType: 'Invoice',
      vendor: 'Northwind Supply Co.',
      documentNumber: 'INV-2026-0001',
      confidence: 98,
      language: 'en',
      summary: 'Commercial tax invoice INV-2026-0001',
    });
    extractMock.mockResolvedValueOnce({
      fields: [
        { key: 'invoice_number', value: 'INV-2026-0001', confidence: 99, evidence: 'INV-2026-0001', page: 1 },
        { key: 'issue_date', value: '30 July 2025', confidence: 98, evidence: '30 July 2025', page: 1 },
        { key: 'vendor_name', value: 'Northwind Supply Co.', confidence: 99, evidence: 'Northwind', page: 1 },
        { key: 'vendor_tax_id', value: '27AABCN1234F1Z5', confidence: 98, evidence: '27AABCN1234F1Z5', page: 1 },
        { key: 'buyer_name', value: 'Eternals Corp', confidence: 98, evidence: 'Eternals', page: 1 },
        { key: 'total_amount', value: '₹2,45,000.00', confidence: 99, evidence: '₹2,45,000.00', page: 1 },
      ],
      missingFields: [],
      suspiciousValues: [],
      summary: 'Invoice INV-2026-0001 with GSTIN 27AABCN1234F1Z5.',
    });

    const up = await request(app)
      .post('/api/documents/upload')
      .set(auth(token))
      .attach('files', buildPdf('TAX INVOICE INV-2026-0001 GSTIN 27AABCN1234F1Z5 Total 245000'), {
        filename: 'normal-invoice.pdf',
        contentType: 'application/pdf',
      });
    const { document, jobId } = up.body.uploaded[0];
    await waitForJob(jobId);

    const docRes = await request(app).get(`/api/documents/${document.id}`).set(auth(token));
    expect(docRes.body.documentNumber).toBe('INV-2026-0001');

    const extRes = await request(app).get(`/api/documents/${document.id}/extraction`).set(auth(token));
    expect(extRes.body.fields.find((f: { id: string }) => f.id === 'vendor_tax_id').value).toBe('27AABCN1234F1Z5');
    expect(extRes.body.fields.find((f: { id: string }) => f.id === 'invoice_number').value).toBe('INV-2026-0001');
    expect(extRes.body.fields.find((f: { id: string }) => f.id === 'total_amount').value).toBe('₹2,45,000.00');
  });
});
