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
import { prisma } from '../src/config/prisma.js';
import {
  documentSensitivityLevel,
  fieldSensitivityLevel,
} from '../src/config/extractionSchemas.js';
import { validateFields } from '../src/services/validation.service.js';
import {
  app,
  auth,
  buildPdf,
  buildTinyPng,
  registerAndLogin,
  resetDatabase,
  waitForJob,
} from './helpers.js';

const classifyMock = vi.mocked(classifyDocument);
const extractMock = vi.mocked(extractDocument);

function certClassification() {
  return {
    documentType: 'Certificate',
    vendor: 'Academy One',
    documentNumber: 'CERT-2026-500',
    confidence: 97,
    language: 'en',
    summary: 'Completion certificate',
  };
}

function certExtraction(overrides?: { certNumConf?: number; issuerConf?: number; certNum?: string | null }) {
  return {
    fields: [
      { key: 'certificate_title', value: 'Cloud Certificate', confidence: 98, evidence: 'Cloud Certificate', page: 1 },
      {
        key: 'certificate_number',
        value: overrides?.certNum === undefined ? 'CERT-2026-500' : overrides.certNum,
        confidence: overrides?.certNumConf ?? 97,
        evidence: 'CERT-2026-500',
        page: 1,
      },
      { key: 'issue_date', value: '2026-08-05', confidence: 97, evidence: '2026-08-05', page: 1 },
      { key: 'expiry_date', value: null, confidence: 0, evidence: null, page: 1 },
      { key: 'status', value: 'Active', confidence: 95, evidence: 'Active', page: 1 },
      { key: 'holder_name', value: 'Ananya Rao', confidence: 98, evidence: 'Ananya Rao', page: 1 },
      { key: 'qualification', value: 'Distributed Systems', confidence: 96, evidence: 'Distributed Systems', page: 1 },
      { key: 'registration_number', value: null, confidence: 0, evidence: null, page: 1 },
      {
        key: 'issuing_authority',
        value: 'Academy One',
        confidence: overrides?.issuerConf ?? 97,
        evidence: 'Academy One',
        page: 1,
      },
      { key: 'jurisdiction', value: 'India', confidence: 92, evidence: 'India', page: 1 },
      { key: 'verification_details', value: 'https://verify.example/500', confidence: 95, evidence: 'URL', page: 1 },
    ],
    missingFields: ['expiry_date', 'registration_number'],
    suspiciousValues: [] as Array<{ field: string; issue: string }>,
    summary: 'Certificate issued to Ananya Rao.',
  };
}

function createBlurryPngBuffer(dir: string): Promise<Buffer> {
  const blurryPath = path.join(dir, 'blurry-cert.png');
  const script = [
    'import cv2, numpy as np, sys',
    'img = np.full((600, 800, 3), 255, dtype=np.uint8)',
    'cv2.putText(img, "CERTIFICATE", (40, 120), cv2.FONT_HERSHEY_SIMPLEX, 1.4, (0, 0, 0), 2)',
    'cv2.putText(img, "CERT-BLUR-1", (40, 220), cv2.FONT_HERSHEY_SIMPLEX, 1.0, (0, 0, 0), 2)',
    'blur = cv2.GaussianBlur(img, (35, 35), 18)',
    'cv2.imwrite(sys.argv[1], blur)',
  ].join('\n');
  execFileSync('python', ['-c', script, blurryPath]);
  return fs.readFile(blurryPath);
}

beforeEach(async () => {
  await resetDatabase();
  classifyMock.mockReset();
  extractMock.mockReset();
  classifyMock.mockResolvedValue(certClassification());
  extractMock.mockResolvedValue(certExtraction());
});

describe('Duplicate Human Verification prevention (DB unique ReviewCase constraint)', () => {
  it('enforces 1 document = at most 1 active ReviewCase across refresh, re-extraction, and concurrent requests', async () => {
    const { token, user } = await registerAndLogin();
    const lowConf = certExtraction({ certNumConf: 82, issuerConf: 80 });
    extractMock.mockResolvedValue(lowConf);

    const pdf = buildPdf('Certificate of Completion awarded to Ananya Rao CERT-2026-500 Academy One');
    const upload = await request(app)
      .post('/api/documents/upload')
      .set(auth(token))
      .attach('files', pdf, { filename: 'one-cert.pdf', contentType: 'application/pdf' });
    expect(upload.status).toBe(201);
    const { document, jobId } = upload.body.uploaded[0];
    await waitForJob(jobId);

    // 1. Exactly one document record and exactly one active ReviewCase.
    expect(await prisma.document.count({ where: { userId: user.id } })).toBe(1);
    expect(await prisma.reviewCase.count({ where: { documentId: document.id, status: 'open' } })).toBe(1);

    // 2. Refresh Human Verification queue multiple times -> still exactly one entry.
    for (let i = 0; i < 3; i += 1) {
      const queueRes = await request(app).get('/api/reviews').set(auth(token));
      expect(queueRes.status).toBe(200);
      expect(queueRes.body).toHaveLength(1);
      expect(queueRes.body[0].documentId).toBe(document.id);
      expect(queueRes.body[0].reviewCaseId).toBeTruthy();
    }

    // 3. Re-extraction / retry -> still exactly ONE active ReviewCase (updated in place).
    const reextract = await request(app).post(`/api/documents/${document.id}/extract`).set(auth(token));
    expect(reextract.status).toBe(202);
    await waitForJob(reextract.body.job.id);
    expect(await prisma.reviewCase.count({ where: { documentId: document.id, status: 'open' } })).toBe(1);

    const queueAfterRetry = await request(app).get('/api/reviews').set(auth(token));
    expect(queueAfterRetry.body).toHaveLength(1);

    // 4. Direct DB duplicate-active-case insertion MUST be rejected by PostgreSQL UNIQUE constraint.
    await expect(
      prisma.reviewCase.create({
        data: {
          documentId: document.id,
          activeDocumentId: document.id,
          userId: user.id,
          status: 'open',
          sensitivityLevel: 'low',
          reason: 'Duplicate attempt',
        },
      }),
    ).rejects.toThrow();

    // 5. Concurrent manual extraction requests serialize cleanly without duplicate active jobs.
    const concurrentJobs = await Promise.all([
      request(app).post(`/api/documents/${document.id}/extract`).set(auth(token)),
      request(app).post(`/api/documents/${document.id}/extract`).set(auth(token)),
      request(app).post(`/api/documents/${document.id}/extract`).set(auth(token)),
    ]);
    const startedJobId = concurrentJobs[0].body.job.id;
    expect(concurrentJobs.every((r) => r.status === 202)).toBe(true);
    expect(concurrentJobs.filter((r) => r.body.alreadyRunning === false)).toHaveLength(1);
    await waitForJob(startedJobId);
    expect(await prisma.reviewCase.count({ where: { documentId: document.id, status: 'open' } })).toBe(1);
  });
});

describe('3-tier sensitivity classification & automatic vs. human verification', () => {
  it('classifies ordinary personal fields as low sensitivity and only restricted identifiers as high', () => {
    expect(fieldSensitivityLevel('Certificate', 'holder_name')).toBe('low');
    expect(fieldSensitivityLevel('Resume / CV', 'candidate_name')).toBe('low');
    expect(fieldSensitivityLevel('Resume / CV', 'contact_email')).toBe('low');
    expect(fieldSensitivityLevel('Invoice', 'total_amount')).toBe('medium');
    expect(fieldSensitivityLevel('Identity Document', 'document_number')).toBe('high');
    expect(fieldSensitivityLevel('Identity Document', 'date_of_birth')).toBe('high');
    expect(fieldSensitivityLevel('Bank Statement', 'account_number')).toBe('high');

    expect(documentSensitivityLevel('Certificate', ['holder_name', 'qualification'])).toBe('low');
    expect(documentSensitivityLevel('Invoice', ['invoice_number', 'total_amount'])).toBe('medium');
    expect(documentSensitivityLevel('Identity Document', ['holder_name', 'document_number'])).toBe('high');
  });

  it('auto-verifies low-sensitivity readable certificates with zero ReviewCase created', async () => {
    const { token } = await registerAndLogin();
    const pdf = buildPdf('Certificate of Completion awarded to Ananya Rao CERT-2026-500 Academy One');
    const res = await request(app)
      .post('/api/documents/upload')
      .set(auth(token))
      .attach('files', pdf, { filename: 'low-sens-cert.pdf', contentType: 'application/pdf' });
    const { document, jobId } = res.body.uploaded[0];
    await waitForJob(jobId);

    const docRes = await request(app).get(`/api/documents/${document.id}`).set(auth(token));
    expect(docRes.body.status).toBe('verified');
    expect(docRes.body.workflowState).toBe('APPROVED');
    expect(docRes.body.verificationDecision).toBe('auto_verified');
    expect(docRes.body.verificationReason).toContain('Automatically verified');
    expect(docRes.body.humanReviewRequired).toBe(false);

    const queueRes = await request(app).get('/api/reviews').set(auth(token));
    expect(queueRes.body).toHaveLength(0);
  });

  it('respects configurable medium-sensitivity policy requiring human review when enabled', async () => {
    const { token } = await registerAndLogin();
    await request(app)
      .patch('/api/settings')
      .set(auth(token))
      .send({ processing: { sensitivityPolicy: { medium: 'human_review' } } });

    const pdf = buildPdf('Certificate of Completion awarded to Ananya Rao CERT-2026-500 Academy One');
    const res = await request(app)
      .post('/api/documents/upload')
      .set(auth(token))
      .attach('files', pdf, { filename: 'med-policy-cert.pdf', contentType: 'application/pdf' });
    const { document, jobId } = res.body.uploaded[0];
    await waitForJob(jobId);

    // Certificate has populated certificate_number + issuing_authority => effective sensitivity is medium.
    const docRes = await request(app).get(`/api/documents/${document.id}`).set(auth(token));
    expect(docRes.body.sensitivityLevel).toBe('medium');
    expect(docRes.body.status).toBe('pending_review');
    expect(docRes.body.verificationDecision).toBe('human_review_required');
    expect(await prisma.reviewCase.count({ where: { documentId: document.id, status: 'open' } })).toBe(1);
  });

  it('escalates blurry certificate image into exactly one open ReviewCase', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'eternals-blur-cert-'));
    try {
      const blurry = await createBlurryPngBuffer(tmpDir);
      const { token } = await registerAndLogin();
      const res = await request(app)
        .post('/api/documents/upload')
        .set(auth(token))
        .attach('files', blurry, { filename: 'blurry-cert.png', contentType: 'image/png' });
      const { document, jobId } = res.body.uploaded[0];
      await waitForJob(jobId);

      const queueRes = await request(app).get('/api/reviews').set(auth(token));
      expect(queueRes.body).toHaveLength(1);
      expect(queueRes.body[0].documentId).toBe(document.id);
      expect(queueRes.body[0].imageQualityNeedsReview).toBe(true);
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });
});

describe('Accept and Reject workflow resolves ReviewCase cleanly', () => {
  it('Accept resolves ReviewCase, records audit metadata, and advances to Final Verification & export', async () => {
    const { token, user } = await registerAndLogin();
    const lowConf = certExtraction({ certNumConf: 82 });
    extractMock.mockResolvedValueOnce(lowConf).mockResolvedValueOnce(lowConf);

    const upload = await request(app)
      .post('/api/documents/upload')
      .set(auth(token))
      .attach('files', buildPdf('Certificate of Completion Ananya Rao CERT-2026-500'), {
        filename: 'accept-me.pdf',
        contentType: 'application/pdf',
      });
    const { document, jobId } = upload.body.uploaded[0];
    await waitForJob(jobId);

    const acceptRes = await request(app)
      .post(`/api/documents/${document.id}/review`)
      .set(auth(token))
      .send({ decision: 'approved', comments: 'Accepted after visual inspection.' });
    expect(acceptRes.status).toBe(200);
    expect(acceptRes.body.finalized).toBe(true);
    expect(acceptRes.body.workflowState).toBe('APPROVED');

    // Queue is cleared & ReviewCase marked accepted with reviewer + timestamp.
    expect((await request(app).get('/api/reviews').set(auth(token))).body).toHaveLength(0);
    const closedCase = await prisma.reviewCase.findFirstOrThrow({ where: { documentId: document.id } });
    expect(closedCase.status).toBe('accepted');
    expect(closedCase.activeDocumentId).toBeNull();
    expect(closedCase.reviewerId).toBe(user.id);
    expect(closedCase.reviewedAt).toBeTruthy();

    // Repeating Accept returns 409.
    const repeat = await request(app)
      .post(`/api/documents/${document.id}/review`)
      .set(auth(token))
      .send({ decision: 'approved', comments: 'Again' });
    expect(repeat.status).toBe(409);

    // Export works after acceptance.
    const csv = await request(app).get(`/api/documents/${document.id}/export?format=csv`).set(auth(token));
    expect(csv.status).toBe(200);
    expect(csv.text).toContain('CERT-2026-500');
  });

  it('Reject resolves ReviewCase, updates status to REJECTED, and blocks export', async () => {
    const { token, user } = await registerAndLogin();
    const lowConf = certExtraction({ certNumConf: 82 });
    extractMock.mockResolvedValueOnce(lowConf).mockResolvedValueOnce(lowConf);

    const upload = await request(app)
      .post('/api/documents/upload')
      .set(auth(token))
      .attach('files', buildPdf('Certificate of Completion Ananya Rao CERT-2026-500'), {
        filename: 'reject-me.pdf',
        contentType: 'application/pdf',
      });
    const { document, jobId } = upload.body.uploaded[0];
    await waitForJob(jobId);

    const rejectRes = await request(app)
      .post(`/api/documents/${document.id}/review`)
      .set(auth(token))
      .send({ decision: 'rejected', comments: 'Stamp is altered.' });
    expect(rejectRes.status).toBe(200);
    expect(rejectRes.body.workflowState).toBe('REJECTED');

    expect((await request(app).get('/api/reviews').set(auth(token))).body).toHaveLength(0);
    const closedCase = await prisma.reviewCase.findFirstOrThrow({ where: { documentId: document.id } });
    expect(closedCase.status).toBe('rejected');
    expect(closedCase.activeDocumentId).toBeNull();
    expect(closedCase.reviewerId).toBe(user.id);
    expect(closedCase.comments).toBe('Stamp is altered.');

    const docRes = await request(app).get(`/api/documents/${document.id}`).set(auth(token));
    expect(docRes.body.workflowState).toBe('REJECTED');
    expect(docRes.body.verificationDecision).toBe('rejected');

    // Rejected document must NOT export as verified data.
    const blockedCsv = await request(app).get(`/api/documents/${document.id}/export?format=csv`).set(auth(token));
    expect(blockedCsv.status).toBe(409);

    // Repeating Reject returns 409.
    const repeat = await request(app)
      .post(`/api/documents/${document.id}/review`)
      .set(auth(token))
      .send({ decision: 'rejected', comments: 'Again' });
    expect(repeat.status).toBe(409);
  });

  it('keeps ReviewCase open when approval fails validation or returns an error', async () => {
    const { token } = await registerAndLogin();
    const missingCertNum = certExtraction({ certNum: null });
    extractMock.mockResolvedValueOnce(missingCertNum).mockResolvedValueOnce(missingCertNum);

    const upload = await request(app)
      .post('/api/documents/upload')
      .set(auth(token))
      .attach('files', buildPdf('Certificate Ananya Rao'), {
        filename: 'invalid-cert.pdf',
        contentType: 'application/pdf',
      });
    const { document, jobId } = upload.body.uploaded[0];
    await waitForJob(jobId);

    const res = await request(app)
      .post(`/api/documents/${document.id}/review`)
      .set(auth(token))
      .send({ decision: 'approved', comments: 'Attempt' });
    expect(res.status).toBe(409);
    expect(res.body.error.message).toContain('Certificate number (missing)');

    // No bogus approved ReviewRecord is persisted and the ReviewCase stays open.
    expect(await prisma.reviewRecord.count({ where: { documentId: document.id, decision: 'approved' } })).toBe(0);
    const openCase = await prisma.reviewCase.findFirstOrThrow({
      where: { documentId: document.id, status: 'open' },
    });
    expect(openCase.activeDocumentId).toBe(document.id);
    const queueRes = await request(app).get('/api/reviews').set(auth(token));
    expect(queueRes.body).toHaveLength(1);
    expect(queueRes.body[0].canAccept).toBe(false);
    expect(queueRes.body[0].blockingReasons.length).toBeGreaterThanOrEqual(1);
  });

  it('groups 2 flagged fields, 5 flagged fields, and 2 distinct documents cleanly as 1 ReviewCase per document', async () => {
    const { token, user } = await registerAndLogin();

    // Document A: 2 missing required fields (same scenario as Adobe hackathon.pdf)
    const twoMissing = certExtraction({ certNum: null });
    twoMissing.fields = twoMissing.fields.map((f) =>
      f.key === 'issue_date' ? { ...f, value: null, confidence: 0, evidence: null } : f,
    );
    extractMock.mockResolvedValueOnce(twoMissing);

    const upA = await request(app)
      .post('/api/documents/upload')
      .set(auth(token))
      .attach('files', buildPdf('Certificate Two Missing Fields Ananya Rao'), {
        filename: 'Adobe hackathon.pdf',
        contentType: 'application/pdf',
      });
    const docA = upA.body.uploaded[0].document.id;
    await waitForJob(upA.body.uploaded[0].jobId);

    const queueA = await request(app).get('/api/reviews').set(auth(token));
    expect(queueA.body).toHaveLength(1);
    expect(queueA.body[0].documentId).toBe(docA);
    expect(queueA.body[0].flags.map((f: { fieldId: string }) => f.fieldId)).toEqual([
      'certificate_number',
      'issue_date',
    ]);
    expect(queueA.body[0].canAccept).toBe(false);
    expect(queueA.body[0].attentionCount).toBe(2);

    // Document B: 5 flagged fields -> still exactly 1 ReviewCase for Document B
    const fiveFlagged = {
      fields: [
        { key: 'certificate_title', value: 'Course', confidence: 95, evidence: null, page: 1 },
        { key: 'certificate_number', value: null, confidence: 0, evidence: null, page: 1 },
        { key: 'issue_date', value: 'not-a-date', confidence: 65, evidence: null, page: 1 },
        { key: 'expiry_date', value: '2020-01-01', confidence: 95, evidence: null, page: 1 },
        { key: 'status', value: 'Active', confidence: 95, evidence: null, page: 1 },
        { key: 'holder_name', value: 'Rohan', confidence: 70, evidence: null, page: 1 },
        { key: 'qualification', value: 'AI', confidence: 95, evidence: null, page: 1 },
        { key: 'registration_number', value: null, confidence: 0, evidence: null, page: 1 },
        { key: 'issuing_authority', value: 'Org', confidence: 72, evidence: null, page: 1 },
        { key: 'jurisdiction', value: 'India', confidence: 95, evidence: null, page: 1 },
        { key: 'verification_details', value: 'Sig', confidence: 95, evidence: null, page: 1 },
      ],
      missingFields: ['certificate_number'],
      suspiciousValues: [],
      summary: 'Five flagged fields certificate',
    };
    extractMock.mockResolvedValueOnce(fiveFlagged).mockResolvedValueOnce(fiveFlagged);

    const upB = await request(app)
      .post('/api/documents/upload')
      .set(auth(token))
      .attach('files', buildPdf('Certificate Five Flagged Fields Rohan'), {
        filename: 'five-flags.pdf',
        contentType: 'application/pdf',
      });
    const docB = upB.body.uploaded[0].document.id;
    await waitForJob(upB.body.uploaded[0].jobId);

    // 2 different documents -> exactly 2 cards, each containing ALL of its own flagged fields
    const queueBoth = await request(app).get('/api/reviews').set(auth(token));
    expect(queueBoth.body).toHaveLength(2);
    const caseA = queueBoth.body.find((c: { documentId: string }) => c.documentId === docA);
    const caseB = queueBoth.body.find((c: { documentId: string }) => c.documentId === docB);
    expect(caseA.flags).toHaveLength(2);
    expect(caseB.flags).toHaveLength(5);
    expect(await prisma.reviewCase.count({ where: { userId: user.id, status: 'open' } })).toBe(2);
    expect(await prisma.reviewCase.count({ where: { documentId: docA, status: 'open' } })).toBe(1);
    expect(await prisma.reviewCase.count({ where: { documentId: docB, status: 'open' } })).toBe(1);

    // Evidence must never leak internal model names
    expect(JSON.stringify(queueBoth.body)).not.toContain('Gemini');
    expect(JSON.stringify(queueBoth.body)).not.toContain('gemini-test-model');
  });
});

describe('Multiple tax rates & line-item discount invoice math validation', () => {
  it('validates invoices with multiple tax rates (5% and 18%) and line-item discounts', () => {
    const outcome = validateFields({
      documentType: 'Invoice',
      fields: [
        { key: 'invoice_number', value: 'INV-MULTI-1', confidence: 98, evidence: null, page: 1 },
        { key: 'issue_date', value: '2026-12-01', confidence: 97, evidence: null, page: 1 },
        { key: 'vendor_name', value: 'MultiTax Traders', confidence: 99, evidence: null, page: 1 },
        { key: 'buyer_name', value: 'Eternals Corp', confidence: 98, evidence: null, page: 1 },
        { key: 'subtotal', value: '₹1,900.00', confidence: 97, evidence: null, page: 1 },
        { key: 'tax_amount', value: '₹225.00', confidence: 97, evidence: null, page: 1 },
        { key: 'total_amount', value: '₹2,125.00', confidence: 98, evidence: null, page: 1 },
      ],
      lineItems: [
        // 1 * 1000 - 100 discount = 900; 5% tax = 45
        { description: 'Essential item', quantity: 1, unitPrice: 1000, taxPercent: 5, taxAmount: 45, discount: 100, lineTotal: 900 },
        // 2 * 500 = 1000; 18% tax = 180
        { description: 'Standard service', quantity: 2, unitPrice: 500, taxPercent: 18, taxAmount: 180, discount: 0, lineTotal: 1000 },
      ],
      suspiciousValues: [],
      confidenceThreshold: 92,
    });

    expect(outcome.mathValidation?.applicable).toBe(true);
    expect(outcome.mathValidation?.passed).toBe(true);
    expect(outcome.mathValidation?.checks.some((c) => c.id === 'multi_tax_rates' && c.passed)).toBe(true);
    expect(outcome.documentStatus).toBe('completed');
  });

  it('flags mismatch when multiple tax rates sum does not match extracted tax amount', () => {
    const outcome = validateFields({
      documentType: 'Invoice',
      fields: [
        { key: 'invoice_number', value: 'INV-MULTI-BAD', confidence: 98, evidence: null, page: 1 },
        { key: 'issue_date', value: '2026-12-01', confidence: 97, evidence: null, page: 1 },
        { key: 'vendor_name', value: 'MultiTax Traders', confidence: 99, evidence: null, page: 1 },
        { key: 'buyer_name', value: 'Eternals Corp', confidence: 98, evidence: null, page: 1 },
        { key: 'subtotal', value: '₹2,000.00', confidence: 97, evidence: null, page: 1 },
        { key: 'tax_amount', value: '₹300.00', confidence: 97, evidence: null, page: 1 }, // expected 50 + 180 = 230
        { key: 'total_amount', value: '₹2,300.00', confidence: 98, evidence: null, page: 1 },
      ],
      lineItems: [
        { description: 'Essential item', quantity: 1, unitPrice: 1000, taxPercent: 5, taxAmount: 50, discount: 0, lineTotal: 1000 },
        { description: 'Standard service', quantity: 2, unitPrice: 500, taxPercent: 18, taxAmount: 180, discount: 0, lineTotal: 1000 },
      ],
      suspiciousValues: [],
      confidenceThreshold: 92,
    });

    expect(outcome.mathValidation?.passed).toBe(false);
    expect(outcome.mathValidation?.checks.find((c) => c.id === 'multi_tax_rates')?.passed).toBe(false);
    expect(outcome.fields.find((f) => f.fieldKey === 'tax_amount')?.status).toBe('error');
  });

  it('preserves SHA-256 duplicate image detection alongside ReviewCase creation', async () => {
    const { token, user } = await registerAndLogin();
    const png = buildTinyPng();
    const first = await request(app)
      .post('/api/documents/upload')
      .set(auth(token))
      .attach('files', png, { filename: 'cert-img.png', contentType: 'image/png' });
    expect(first.status).toBe(201);
    await waitForJob(first.body.uploaded[0].jobId);

    const second = await request(app)
      .post('/api/documents/upload')
      .set(auth(token))
      .attach('files', png, { filename: 'cert-img-copy.png', contentType: 'image/png' });
    expect(second.status).toBe(409);
    expect(second.body.error.code).toBe('DUPLICATE_IMAGE');
    expect(await prisma.document.count({ where: { userId: user.id } })).toBe(1);
  });

  it('supports Excel (.xlsx) export of verified certificate with real workbook XML', async () => {
    const { token } = await registerAndLogin();
    const upload = await request(app)
      .post('/api/documents/upload')
      .set(auth(token))
      .attach('files', buildPdf('Certificate of Completion Ananya Rao CERT-2026-500'), {
        filename: 'verified-cert.pdf',
        contentType: 'application/pdf',
      });
    const { document, jobId } = upload.body.uploaded[0];
    await waitForJob(jobId);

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
    const zip = await JSZip.loadAsync(xlsxRes.body as Buffer);
    const sheet1 = await zip.file('xl/worksheets/sheet1.xml')!.async('string');
    expect(sheet1).toContain('CERT-2026-500');
  });
});

describe('Specific evidence-based Human Verification reasons', () => {
  it('returns distinct field-level reasons, requirements, guidance, and document summary for missing, low-confidence, and math issues', async () => {
    const { token } = await registerAndLogin();

    // 1. Certificate with missing certificate_number and low-confidence issuing_authority
    const certIssue = certExtraction({ certNum: null, issuerConf: 78 });
    extractMock.mockResolvedValueOnce(certIssue).mockResolvedValueOnce(certIssue);
    const upCert = await request(app)
      .post('/api/documents/upload')
      .set(auth(token))
      .attach('files', buildPdf('Certificate of Completion awarded to Ananya Rao'), {
        filename: 'missing-and-lowconf.pdf',
        contentType: 'application/pdf',
      });
    const certId = upCert.body.uploaded[0].document.id;
    await waitForJob(upCert.body.uploaded[0].jobId);

    const certQueue = await request(app).get('/api/reviews').set(auth(token));
    const certCase = certQueue.body.find((c: { documentId: string }) => c.documentId === certId);
    expect(certCase.attentionSummary).toContain('2 specific issues');
    expect(certCase.attentionReasons).toHaveLength(2);

    const missingFlag = certCase.flags.find((f: { fieldId: string }) => f.fieldId === 'certificate_number');
    expect(missingFlag.extractedValue).toBe('Missing');
    expect(missingFlag.issueCategory).toBe('missing');
    expect(missingFlag.reasonForReview).toBe('The certificate number could not be extracted from the source document.');
    expect(missingFlag.expectedRequirement).toContain('Required for Certificate');
    expect(missingFlag.reviewerGuidance).toContain('page 1');

    const lowConfFlag = certCase.flags.find((f: { fieldId: string }) => f.fieldId === 'issuing_authority');
    expect(lowConfFlag.issueCategory).toBe('low_confidence');
    expect(lowConfFlag.reasonForReview).toContain('78.0% confidence');

    // 2. Invoice with grand total math mismatch
    classifyMock.mockResolvedValueOnce({
      documentType: 'Invoice',
      vendor: 'ABC Tech',
      documentNumber: 'INV-MATH-1',
      confidence: 98,
      language: 'en',
      summary: 'Tax invoice',
    });
    extractMock.mockResolvedValueOnce({
      fields: [
        { key: 'invoice_number', value: 'INV-MATH-1', confidence: 98, evidence: 'INV-MATH-1', page: 1 },
        { key: 'issue_date', value: '2026-12-01', confidence: 97, evidence: '2026-12-01', page: 1 },
        { key: 'vendor_name', value: 'ABC Tech', confidence: 98, evidence: 'ABC Tech', page: 1 },
        { key: 'buyer_name', value: 'Eternals', confidence: 98, evidence: 'Eternals', page: 1 },
        { key: 'subtotal', value: '₹1,000.00', confidence: 97, evidence: '₹1,000.00', page: 1 },
        { key: 'tax_amount', value: '₹180.00', confidence: 97, evidence: '₹180.00', page: 1 },
        { key: 'total_amount', value: '₹1,500.00', confidence: 98, evidence: '₹1,500.00', page: 1 },
      ],
      missingFields: [],
      suspiciousValues: [],
      summary: 'Invoice with wrong grand total.',
    });
    const upInv = await request(app)
      .post('/api/documents/upload')
      .set(auth(token))
      .attach('files', buildPdf('TAX INVOICE INV-MATH-1 Subtotal 1000 Tax 180 Total 1500'), {
        filename: 'math-reason.pdf',
        contentType: 'application/pdf',
      });
    const invId = upInv.body.uploaded[0].document.id;
    await waitForJob(upInv.body.uploaded[0].jobId);

    const invQueue = await request(app).get('/api/reviews').set(auth(token));
    const invCase = invQueue.body.find((c: { documentId: string }) => c.documentId === invId);
    const totalFlag = invCase.flags.find((f: { fieldId: string }) => f.fieldId === 'total_amount');
    expect(totalFlag.issueCategory).toBe('math_mismatch');
    expect(totalFlag.reasonForReview).toContain('1,500');
    expect(totalFlag.reasonForReview).toContain('1,180');
    expect(invCase.canAccept).toBe(false);
    expect(invCase.attentionReasons.some((r: string) => r.includes('1,500'))).toBe(true);
  });

  it('uses explicit fallback text when a flagged field has no determinable reason', async () => {
    const { token, user } = await registerAndLogin();
    const doc = await prisma.document.create({
      data: {
        userId: user.id,
        name: 'mystery.pdf',
        mimeType: 'application/pdf',
        extension: 'pdf',
        sizeBytes: 100,
        checksum: 'abc123',
        storagePath: `${user.id}/mystery.pdf`,
        documentType: 'Other',
        status: 'requires_review',
        workflowState: 'PENDING_REVIEW',
        verification: 'flagged',
        uploadedBy: user.fullName,
      },
    });
    await prisma.extractionResult.create({
      data: {
        documentId: doc.id,
        version: 1,
        documentType: 'Other',
        model: 'test',
        flaggedCount: 1,
        fields: {
          create: [
            {
              fieldKey: 'title',
              label: 'Title',
              groupName: 'Summary',
              value: 'Sample',
              confidence: 99,
              status: 'warning',
              reviewStatus: 'pending',
              regionId: 'R-01',
              note: 'Needs Review',
              orderIndex: 0,
            },
          ],
        },
      },
    });
    await prisma.reviewCase.create({
      data: {
        documentId: doc.id,
        activeDocumentId: doc.id,
        userId: user.id,
        status: 'open',
        sensitivityLevel: 'low',
        reason: 'Needs Review',
      },
    });

    const queue = await request(app).get('/api/reviews').set(auth(token));
    expect(queue.body).toHaveLength(1);
    expect(queue.body[0].flags[0].reasonForReview).toBe(
      'Reason could not be determined – manual inspection required',
    );
    expect(queue.body[0].attentionSummary).toBe(
      'Reason could not be determined – manual inspection required',
    );
  });
});
