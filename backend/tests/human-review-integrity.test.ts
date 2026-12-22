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
import { AppError } from '../src/utils/errors.js';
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

function certClassification() {
  return {
    documentType: 'Certificate',
    vendor: 'SKCET Institute',
    documentNumber: 'CERT-2026-100',
    confidence: 96,
    language: 'en',
    summary: 'Certificate of completion',
  };
}

function certExtraction(overrides?: {
  certNumConf?: number;
  issueDateConf?: number;
  issuerConf?: number;
  certNum?: string | null;
  issueDate?: string | null;
}) {
  return {
    fields: [
      { key: 'certificate_title', value: null, confidence: 0, evidence: null, page: 1 },
      { key: 'certificate_number', value: overrides?.certNum === undefined ? 'CERT-2026-100' : overrides.certNum, confidence: overrides?.certNumConf ?? 96, evidence: 'Cert ID: CERT-2026-100', page: 1 },
      { key: 'issue_date', value: overrides?.issueDate === undefined ? '2026-08-05' : overrides.issueDate, confidence: overrides?.issueDateConf ?? 96, evidence: 'Issued: August 5, 2026', page: 1 },
      { key: 'expiry_date', value: null, confidence: 0, evidence: null, page: 1 },
      { key: 'status', value: null, confidence: 0, evidence: null, page: 1 },
      { key: 'holder_name', value: 'Jane Doe', confidence: 97, evidence: 'Awarded to Jane Doe', page: 1 },
      { key: 'qualification', value: 'Full Stack Development', confidence: 96, evidence: 'Full Stack Development', page: 1 },
      { key: 'registration_number', value: null, confidence: 0, evidence: null, page: 1 },
      { key: 'issuing_authority', value: 'SKCET Institute', confidence: overrides?.issuerConf ?? 96, evidence: 'SKCET Institute', page: 1 },
      { key: 'jurisdiction', value: null, confidence: 0, evidence: null, page: 1 },
      { key: 'verification_details', value: 'Authorized Signature', confidence: 95, evidence: 'Authorized Signature', page: 1 },
    ],
    missingFields: ['certificate_title', 'expiry_date', 'status', 'registration_number', 'jurisdiction'],
    suspiciousValues: [] as Array<{ field: string; issue: string }>,
    summary: 'Certificate issued by SKCET Institute.',
    meta: {
      primaryModel: 'gemini-test-model',
      fallbackModel: 'gemini-fallback-test-model',
      modelUsed: 'gemini-test-model',
      fallbackUsed: false,
      attempts: 1,
      retryDurationMs: 0,
      finalOutcome: 'success' as const,
      responseStatus: 200,
      extractionMethod: 'ai' as const,
    },
  };
}

async function uploadCert(token: string, name = 'certificate.pdf') {
  const res = await request(app)
    .post('/api/documents/upload')
    .set(auth(token))
    .attach('files', buildPdf('Certificate of Completion awarded to Jane Doe CERT-2026-100'), {
      filename: name,
      contentType: 'application/pdf',
    });
  expect(res.status).toBe(201);
  return res.body.uploaded[0] as { document: { id: string }; jobId: string };
}

beforeEach(async () => {
  await resetDatabase();
  classifyMock.mockReset();
  extractMock.mockReset();
});

describe('Human Review, Final Verification & Pipeline Integrity', () => {
  it('1. document with no review requirements reaches final verification and is APPROVED', async () => {
    const { token } = await registerAndLogin();
    classifyMock.mockResolvedValueOnce(certClassification());
    extractMock.mockResolvedValueOnce(certExtraction());

    const { document, jobId } = await uploadCert(token);
    const job = await waitForJob(jobId);
    expect(job.status).toBe('completed');

    const stages = job.stages as Array<{ id: string; status: string; output?: Record<string, unknown> }>;
    const verifyStage = stages.find((s) => s.id === 'verification');
    expect(verifyStage?.status).toBe('completed');
    expect(verifyStage?.output).toMatchObject({
      workflowState: 'APPROVED',
      processingCompleted: true,
      finalApprovalSealed: true,
      auditType: 'final_approval_seal',
    });

    const docRes = await request(app).get(`/api/documents/${document.id}`).set(auth(token));
    expect(docRes.body.status).toBe('verified');
    expect(docRes.body.workflowState).toBe('APPROVED');
    expect(docRes.body.finalVerifiedAt).toBeTruthy();
  });

  it('2. document with unresolved review fields stays PENDING_REVIEW and blocks premature final approval', async () => {
    const { token } = await registerAndLogin();
    classifyMock.mockResolvedValueOnce(certClassification());
    const lowConf = certExtraction({ certNumConf: 88, issuerConf: 87 });
    extractMock.mockResolvedValueOnce(lowConf).mockResolvedValueOnce(lowConf);

    const { document, jobId } = await uploadCert(token);
    const job = await waitForJob(jobId);
    expect(job.status).toBe('completed');

    const stages = job.stages as Array<{ id: string; status: string; output?: Record<string, unknown>; messages: Array<{ text: string }> }>;
    const verifyStage = stages.find((s) => s.id === 'verification');
    expect(verifyStage?.status).toBe('warning');
    expect(verifyStage?.output).toMatchObject({
      workflowState: 'PENDING_REVIEW',
      processingCompleted: true,
      finalApprovalSealed: false,
      auditType: 'processing_audit',
    });
    expect(verifyStage?.messages.some((m) => m.text.includes('awaiting human approval'))).toBe(true);

    const docRes = await request(app).get(`/api/documents/${document.id}`).set(auth(token));
    expect(docRes.body.status).toBe('pending_review');
    expect(docRes.body.workflowState).toBe('PENDING_REVIEW');
    expect(docRes.body.finalVerifiedAt).toBeNull();

    // Attempting final verification while fields are unresolved MUST be rejected with 409.
    const finalize = await request(app).post(`/api/documents/${document.id}/review/finalize`).set(auth(token));
    expect(finalize.status).toBe(409);
    expect(finalize.body.error.message).toContain('unresolved');
  });

  it('3. approving one field does not resolve remaining fields', async () => {
    const { token } = await registerAndLogin();
    classifyMock.mockResolvedValueOnce(certClassification());
    const lowConf = certExtraction({ certNumConf: 88, issuerConf: 87 });
    extractMock.mockResolvedValueOnce(lowConf).mockResolvedValueOnce(lowConf);

    const { document, jobId } = await uploadCert(token);
    await waitForJob(jobId);

    const approveOne = await request(app)
      .post(`/api/documents/${document.id}/review/fields/certificate_number/approve`)
      .set(auth(token))
      .send({ comments: 'Matches certificate header' });
    expect(approveOne.status).toBe(200);
    expect(approveOne.body.reviewStatus).toBe('approved');
    expect(approveOne.body.unresolvedCount).toBe(1);
    expect(approveOne.body.finalized).toBe(false);
    expect(approveOne.body.workflowState).toBe('PENDING_REVIEW');

    const reviews = await request(app).get('/api/reviews').set(auth(token));
    expect(reviews.body).toHaveLength(1);
    expect(reviews.body[0].resolvedCount).toBe(1);
    expect(reviews.body[0].unresolvedCount).toBe(1);
    expect(reviews.body[0].canFinalizeApproval).toBe(false);
  });

  it('4. correcting a field persists the correction while preserving originalValue and audit metadata', async () => {
    const { token, user } = await registerAndLogin();
    classifyMock.mockResolvedValueOnce(certClassification());
    const lowConf = certExtraction({ certNumConf: 85, issuerConf: 86 });
    extractMock.mockResolvedValueOnce(lowConf).mockResolvedValueOnce(lowConf);

    const { document, jobId } = await uploadCert(token);
    await waitForJob(jobId);

    // Reason is required
    const missingReason = await request(app)
      .post(`/api/documents/${document.id}/review/fields/certificate_number/correct`)
      .set(auth(token))
      .send({ value: 'CERT-2026-999', reason: '   ' });
    expect(missingReason.status).toBe(400);

    const corrected = await request(app)
      .post(`/api/documents/${document.id}/review/fields/certificate_number/correct`)
      .set(auth(token))
      .send({ value: 'CERT-2026-999', reason: 'Typo corrected from page 1 scan' });
    expect(corrected.status).toBe(200);
    expect(corrected.body.originalValue).toBe('CERT-2026-100');
    expect(corrected.body.value).toBe('CERT-2026-999');
    expect(corrected.body.reviewStatus).toBe('corrected');
    expect(corrected.body.finalized).toBe(false);

    const extraction = await request(app).get(`/api/documents/${document.id}/extraction`).set(auth(token));
    const certField = extraction.body.fields.find((f: { id: string }) => f.id === 'certificate_number');
    expect(certField.value).toBe('CERT-2026-999');
    expect(certField.originalValue).toBe('CERT-2026-100');
    expect(certField.reviewedBy).toBe(user.id);
    expect(certField.reviewedByName).toBe(user.fullName);
    expect(certField.correctionReason).toBe('Typo corrected from page 1 scan');
    expect(certField.reviewedAt).toBeTruthy();

    const record = await prisma.reviewRecord.findFirstOrThrow({
      where: { documentId: document.id, fieldKey: 'certificate_number' },
    });
    expect(record.decision).toBe('corrected');
    expect(record.previousValue).toBe('CERT-2026-100');
    expect(record.newValue).toBe('CERT-2026-999');
  });

  it('5. resolving the last required review triggers final verification and seals APPROVED', async () => {
    const { token } = await registerAndLogin();
    classifyMock.mockResolvedValueOnce(certClassification());
    const lowConf = certExtraction({ certNumConf: 88, issuerConf: 87 });
    extractMock.mockResolvedValueOnce(lowConf).mockResolvedValueOnce(lowConf);

    const { document, jobId } = await uploadCert(token);
    await waitForJob(jobId);

    await request(app)
      .post(`/api/documents/${document.id}/review/fields/certificate_number/approve`)
      .set(auth(token))
      .send({ comments: 'Verified' });

    const last = await request(app)
      .post(`/api/documents/${document.id}/review/fields/issuing_authority/correct`)
      .set(auth(token))
      .send({ value: 'SKCET Coimbatore', reason: 'Full official name' });
    expect(last.status).toBe(200);
    expect(last.body.unresolvedCount).toBe(0);
    expect(last.body.finalized).toBe(true);
    expect(last.body.workflowState).toBe('APPROVED');
    expect(last.body.documentStatus).toBe('completed');
    expect(last.body.verification).toBe('passed');

    const docRes = await request(app).get(`/api/documents/${document.id}`).set(auth(token));
    expect(docRes.body.workflowState).toBe('APPROVED');
    expect(docRes.body.approvedAt).toBeTruthy();
    expect(docRes.body.finalVerifiedAt).toBeTruthy();

    const pipeline = await request(app).get(`/api/documents/${document.id}/pipeline`).set(auth(token));
    const verifyStage = pipeline.body.stages.find((s: { id: string }) => s.id === 'verification');
    expect(verifyStage.status).toBe('completed');
    expect(verifyStage.output.finalApprovalSealed).toBe(true);
    expect(verifyStage.output.auditType).toBe('final_approval_seal');
  });

  it('6. repeated approval does not duplicate review decisions', async () => {
    const { token } = await registerAndLogin();
    classifyMock.mockResolvedValueOnce(certClassification());
    const lowConf = certExtraction({ certNumConf: 88, issuerConf: 87 });
    extractMock.mockResolvedValueOnce(lowConf).mockResolvedValueOnce(lowConf);

    const { document, jobId } = await uploadCert(token);
    await waitForJob(jobId);

    const first = await request(app)
      .post(`/api/documents/${document.id}/review/fields/certificate_number/approve`)
      .set(auth(token))
      .send({ comments: 'Confirmed once' });
    expect(first.status).toBe(200);

    const duplicate = await request(app)
      .post(`/api/documents/${document.id}/review/fields/certificate_number/approve`)
      .set(auth(token))
      .send({ comments: 'Duplicate click' });
    expect(duplicate.status).toBe(409);

    const records = await prisma.reviewRecord.findMany({
      where: { documentId: document.id, fieldKey: 'certificate_number', decision: 'approved' },
    });
    expect(records).toHaveLength(1);
  });

  it('7. unauthorized users cannot approve, correct, or finalize another user document', async () => {
    const owner = await registerAndLogin('owner-rev@example.com', 'Owner');
    const intruder = await registerAndLogin('intruder-rev@example.com', 'Intruder');
    classifyMock.mockResolvedValueOnce(certClassification());
    const lowConf = certExtraction({ certNumConf: 88 });
    extractMock.mockResolvedValueOnce(lowConf).mockResolvedValueOnce(lowConf);

    const { document, jobId } = await uploadCert(owner.token);
    await waitForJob(jobId);

    const approve = await request(app)
      .post(`/api/documents/${document.id}/review/fields/certificate_number/approve`)
      .set(auth(intruder.token))
      .send({});
    expect(approve.status).toBe(404);

    const correct = await request(app)
      .post(`/api/documents/${document.id}/review/fields/certificate_number/correct`)
      .set(auth(intruder.token))
      .send({ value: 'HACKED', reason: 'Attempt' });
    expect(correct.status).toBe(404);

    const finalize = await request(app)
      .post(`/api/documents/${document.id}/review/finalize`)
      .set(auth(intruder.token));
    expect(finalize.status).toBe(404);

    const docRes = await request(app).get(`/api/documents/${document.id}`).set(auth(owner.token));
    expect(docRes.body.workflowState).toBe('PENDING_REVIEW');
  });

  it('8. Gemini 503 during extraction fails cleanly without fabricating results', async () => {
    const { token } = await registerAndLogin();
    classifyMock.mockResolvedValueOnce(certClassification());
    extractMock.mockRejectedValueOnce(
      new AppError(503, 'Gemini model temporarily unavailable (high demand).', 'AI_SERVICE_UNAVAILABLE', {
        stage: 'gemini',
        httpStatus: 503,
        errorCategory: 'AI_SERVICE_UNAVAILABLE',
      }),
    );

    const { document, jobId } = await uploadCert(token);
    const job = await waitForJob(jobId);
    expect(job.status).toBe('failed');

    const docRes = await request(app).get(`/api/documents/${document.id}`).set(auth(token));
    expect(docRes.body.status).toBe('failed');
    expect(docRes.body.workflowState).toBe('VERIFICATION_FAILED');

    const extraction = await request(app).get(`/api/documents/${document.id}/extraction`).set(auth(token));
    expect(extraction.body.ready).toBe(false);
    expect(extraction.body.fields).toHaveLength(0);
  });

  it('9. failed final verification is persisted as VERIFICATION_FAILED when required data remains invalid', async () => {
    const { token } = await registerAndLogin();
    classifyMock.mockResolvedValueOnce(certClassification());
    // Required certificate_number is missing AND issue_date is invalid!
    const bad = certExtraction({ certNum: null, issueDate: 'not-a-date' });
    extractMock.mockResolvedValueOnce(bad).mockResolvedValueOnce(bad);

    const { document, jobId } = await uploadCert(token);
    await waitForJob(jobId);

    // Attempting to approve missing or invalid required fields MUST be rejected with 409.
    const certApprove = await request(app)
      .post(`/api/documents/${document.id}/review/fields/certificate_number/approve`)
      .set(auth(token))
      .send({ comments: 'Attempted approve while missing' });
    expect(certApprove.status).toBe(409);

    const dateApprove = await request(app)
      .post(`/api/documents/${document.id}/review/fields/issue_date/approve`)
      .set(auth(token))
      .send({ comments: 'Attempted approve invalid date' });
    expect(dateApprove.status).toBe(409);

    const docApprove = await request(app)
      .post(`/api/documents/${document.id}/review`)
      .set(auth(token))
      .send({ decision: 'approved', comments: 'Attempted document accept' });
    expect(docApprove.status).toBe(409);

    const docRes = await request(app).get(`/api/documents/${document.id}`).set(auth(token));
    expect(docRes.body.workflowState).toBe('VERIFICATION_FAILED');
    expect(docRes.body.finalVerifiedAt).toBeNull();
    expect(await prisma.reviewRecord.count({ where: { documentId: document.id, decision: 'approved' } })).toBe(0);
  });

  it('10. validation ignores false AI future-date flags for past dates and surfaces highest-severity error notes', () => {
    const outcome = validateFields({
      documentType: 'Certificate',
      fields: [
        { key: 'certificate_number', value: 'CERT-1', confidence: 96, evidence: 'CERT-1', page: 1 },
        { key: 'holder_name', value: 'Jane Doe', confidence: 96, evidence: 'Jane Doe', page: 1 },
        { key: 'issue_date', value: 'August 5, 2026', confidence: 90, evidence: 'August 5, 2026', page: 1 },
      ],
      suspiciousValues: [
        { field: 'issue_date', issue: 'The issue date is set in the future (August 5, 2026).' },
      ],
      confidenceThreshold: 92,
      now: new Date('2026-12-21T00:00:00Z'),
    });
    const issueField = outcome.fields.find((f) => f.fieldKey === 'issue_date')!;
    // False future-date claim rejected — only low-confidence warning remains!
    expect(issueField.status).toBe('warning');
    expect(issueField.note).toContain('below the 92% threshold');

    // Genuine error escalates note to error message (not stuck on earlier warning note!)
    const genuineError = validateFields({
      documentType: 'Certificate',
      fields: [
        { key: 'certificate_number', value: 'CERT-1', confidence: 96, evidence: 'CERT-1', page: 1 },
        { key: 'holder_name', value: 'Jane Doe', confidence: 96, evidence: 'Jane Doe', page: 1 },
        { key: 'issue_date', value: 'August 5, 2026', confidence: 90, evidence: 'August 5, 2026', page: 1 },
      ],
      suspiciousValues: [
        { field: 'issue_date', issue: 'Contradicts date printed on signature seal.' },
      ],
      confidenceThreshold: 92,
      now: new Date('2026-12-21T00:00:00Z'),
    });
    const errField = genuineError.fields.find((f) => f.fieldKey === 'issue_date')!;
    expect(errField.status).toBe('error');
    expect(errField.note).toContain('Contradicts date printed on signature seal');
  });
});
