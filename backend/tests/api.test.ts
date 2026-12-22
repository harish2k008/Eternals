import fs from 'node:fs/promises';
import path from 'node:path';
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
import { env } from '../src/config/env.js';
import {
  app,
  auth,
  buildPdf,
  registerAndLogin,
  resetDatabase,
  uploadPdf,
  waitForJob,
} from './helpers.js';

const classifyMock = vi.mocked(classifyDocument);
const extractMock = vi.mocked(extractDocument);

function invoiceAiResult(total = '₹2,45,000.00', taxConfidence = 97) {
  return {
    fields: [
      { key: 'invoice_number', value: 'INV-2026-0001', confidence: 98, evidence: 'Invoice No: INV-2026-0001', page: 1 },
      { key: 'issue_date', value: 'Dec 18, 2026', confidence: 97, evidence: 'Date: Dec 18, 2026', page: 1 },
      { key: 'due_date', value: 'Jan 17, 2027', confidence: 96, evidence: null, page: 1 },
      { key: 'vendor_name', value: 'Northwind Supply Co.', confidence: 99, evidence: 'Northwind Supply Co.', page: 1 },
      { key: 'vendor_tax_id', value: '27AABCN1234F1Z5', confidence: taxConfidence, evidence: 'GSTIN 27AABCN1234F1Z5', page: 1 },
      { key: 'buyer_name', value: 'Summit Retail Group', confidence: 98, evidence: null, page: 1 },
      { key: 'subtotal', value: '₹2,20,000.00', confidence: 97, evidence: null, page: 1 },
      { key: 'tax_amount', value: '₹25,000.00', confidence: 97, evidence: null, page: 1 },
      { key: 'total_amount', value: total, confidence: 98, evidence: null, page: 1 },
    ],
    missingFields: [] as string[],
    suspiciousValues: [] as Array<{ field: string; issue: string }>,
    summary: 'Tax invoice from Northwind Supply Co.',
  };
}

beforeEach(async () => {
  await resetDatabase();
  classifyMock.mockReset();
  extractMock.mockReset();
  classifyMock.mockResolvedValue({
    documentType: 'Invoice',
    vendor: 'Northwind Supply Co.',
    documentNumber: 'INV-2026-0001',
    confidence: 97,
    language: 'en',
    summary: 'Tax invoice',
  });
  extractMock.mockResolvedValue(invoiceAiResult());
});

describe('authentication', () => {
  it('registers, logs in and returns the current user', async () => {
    const registered = await registerAndLogin();
    expect(registered.token).toBeTruthy();

    const duplicate = await request(app)
      .post('/api/auth/register')
      .send({ email: 'tester@example.com', fullName: 'Other', password: 'password123' });
    expect(duplicate.status).toBe(409);

    const wrong = await request(app)
      .post('/api/auth/login')
      .send({ email: 'tester@example.com', password: 'wrong-password' });
    expect(wrong.status).toBe(401);

    const login = await request(app)
      .post('/api/auth/login')
      .send({ email: 'tester@example.com', password: 'password123' });
    expect(login.status).toBe(200);

    const me = await request(app).get('/api/auth/me').set(auth(login.body.token));
    expect(me.status).toBe(200);
    expect(me.body.user.email).toBe('tester@example.com');

    const unauthorized = await request(app).get('/api/documents');
    expect(unauthorized.status).toBe(401);
  });

  it('changes the password after validating the current one', async () => {
    const { token } = await registerAndLogin();
    const bad = await request(app)
      .post('/api/auth/change-password')
      .set(auth(token))
      .send({ currentPassword: 'nope', newPassword: 'newpassword123' });
    expect(bad.status).toBe(400);
    const ok = await request(app)
      .post('/api/auth/change-password')
      .set(auth(token))
      .send({ currentPassword: 'password123', newPassword: 'newpassword123' });
    expect(ok.status).toBe(200);
    const login = await request(app)
      .post('/api/auth/login')
      .send({ email: 'tester@example.com', password: 'newpassword123' });
    expect(login.status).toBe(200);
  });
});

describe('file upload validation and processing', () => {
  it('rejects unsupported formats, empty files and spoofed file signatures', async () => {
    const { token } = await registerAndLogin();

    const textFile = await request(app)
      .post('/api/documents/upload')
      .set(auth(token))
      .attach('files', Buffer.from('hello'), 'notes.txt');
    expect(textFile.status).toBe(400);

    const spoofed = await request(app)
      .post('/api/documents/upload')
      .set(auth(token))
      .attach('files', Buffer.from('this is not really a pdf'), 'fake.pdf');
    expect(spoofed.status).toBe(400);
    expect(spoofed.body.error.message.toLowerCase()).toContain('valid pdf');

    const empty = await request(app)
      .post('/api/documents/upload')
      .set(auth(token))
      .attach('files', Buffer.alloc(0), 'empty.pdf');
    expect(empty.status).toBe(400);
  });

  it('stores the uploaded file, runs Gemini extraction and serves real results', async () => {
    const { token, user } = await registerAndLogin();
    const upload = await uploadPdf(token, 'INV-2026-0001.pdf');
    expect(upload.status).toBe(201);
    const { document, jobId } = upload.body.uploaded[0];
    expect(jobId).toBeTruthy();

    const stored = await prisma.document.findUniqueOrThrow({ where: { id: document.id } });
    expect(stored.userId).toBe(user.id);
    expect(stored.checksum).toMatch(/^[a-f0-9]{64}$/);
    const filePath = path.resolve(env.uploadDir, stored.storagePath);
    const fileStat = await fs.stat(filePath);
    expect(fileStat.size).toBeGreaterThan(100);

    const job = await waitForJob(jobId);
    expect(job.status).toBe('completed');
    expect(job.durationMs).toBeGreaterThanOrEqual(1);
    expect(classifyMock).toHaveBeenCalledTimes(1);
    expect(extractMock).toHaveBeenCalledTimes(1);
    const stages = job.stages as Array<{
      id: string;
      status: string;
      startedAt?: string | null;
      finishedAt?: string | null;
      durationMs: number;
      output?: Record<string, unknown> | null;
    }>;
    expect(stages).toHaveLength(11);
    expect(stages.every((stage) => stage.status === 'completed')).toBe(true);
    expect(stages.every((stage) => Boolean(stage.startedAt && stage.finishedAt && stage.durationMs >= 1))).toBe(true);
    expect(stages.find((stage) => stage.id === 'classification')?.output).toMatchObject({ documentType: 'Invoice' });
    expect(stages.find((stage) => stage.id === 'ocr')?.output).toMatchObject({ method: 'pdf-text' });

    const extraction = await request(app).get(`/api/documents/${document.id}/extraction`).set(auth(token));
    expect(extraction.status).toBe(200);
    expect(extraction.body.ready).toBe(true);
    expect(extraction.body.fields).toHaveLength(15);
    expect(extraction.body.flaggedCount).toBe(0);
    expect(extraction.body.averageConfidence).toBeGreaterThan(90);
    const invoiceNumber = extraction.body.fields.find((field: { id: string }) => field.id === 'invoice_number');
    expect(invoiceNumber.value).toBe('INV-2026-0001');
    expect(invoiceNumber.evidence).toContain('INV-2026-0001');
    expect(extraction.body.groups.length).toBeGreaterThan(0);

    const docResponse = await request(app).get(`/api/documents/${document.id}`).set(auth(token));
    expect(docResponse.body.status).toBe('verified');
    expect(docResponse.body.verification).toBe('passed');
    expect(docResponse.body.type).toBe('Invoice');

    const list = await request(app).get('/api/documents?search=Northwind').set(auth(token));
    expect(list.body.items).toHaveLength(1);
    expect(list.body.items[0].vendor).toBe('Northwind Supply Co.');

    const analytics = await request(app).get('/api/analytics/overview').set(auth(token));
    expect(analytics.body.summary.total).toBe(1);
    expect(analytics.body.summary.verified).toBe(1);
    expect(analytics.body.typeDistribution[0].name).toBe('Invoice');
    expect(analytics.body.processing.completedRuns).toBe(1);

    const trends = await request(app).get('/api/analytics/trends').set(auth(token));
    expect(trends.body.daily).toHaveLength(7);
    expect(trends.body.weeklyProcessedTotal).toBe(1);

    const activities = await request(app).get('/api/activities').set(auth(token));
    expect(activities.body.length).toBeGreaterThanOrEqual(4);
    expect(activities.body.some((item: { kind: string }) => item.kind === 'upload')).toBe(true);
    expect(activities.body.some((item: { kind: string }) => item.kind === 'extraction')).toBe(true);

    // Download the original
    const download = await request(app).get(`/api/documents/${document.id}/download`).set(auth(token));
    expect(download.status).toBe(200);
    expect(download.headers['content-type']).toContain('application/pdf');

    // Reprocess keeps extraction history
    const reprocess = await request(app).post(`/api/documents/${document.id}/extract`).set(auth(token));
    expect(reprocess.status).toBe(202);
    await waitForJob(reprocess.body.job.id);
    const history = await request(app).get(`/api/documents/${document.id}/extraction/history`).set(auth(token));
    expect(history.body.versions).toHaveLength(2);
    expect(history.body.versions[0].version).toBe(2);

    // Delete removes database rows and the stored file
    const removed = await request(app).delete(`/api/documents/${document.id}`).set(auth(token));
    expect(removed.status).toBe(200);
    expect(await prisma.document.count()).toBe(0);
    await expect(fs.stat(filePath)).rejects.toThrow();

    // The activity feed survives the deletion
    const afterDelete = await request(app).get('/api/activities').set(auth(token));
    expect(afterDelete.body.length).toBeGreaterThan(0);
  });

  it('flags mismatched values and supports the review and correction workflow', async () => {
    const { token } = await registerAndLogin();
    extractMock.mockResolvedValue(invoiceAiResult('₹2,52,000.00'));

    const upload = await uploadPdf(token, 'INV-2026-0002.pdf');
    const { document, jobId } = upload.body.uploaded[0];
    await waitForJob(jobId);

    const doc = await request(app).get(`/api/documents/${document.id}`).set(auth(token));
    expect(doc.body.status).toBe('pending_review');
    expect(doc.body.verification).toBe('mismatch');

    const reviews = await request(app).get('/api/reviews').set(auth(token));
    expect(reviews.body).toHaveLength(1);
    const reviewCase = reviews.body[0];
    expect(reviewCase.documentId).toBe(document.id);
    const flag = reviewCase.flags.find((item: { fieldId: string }) => item.fieldId === 'total_amount');
    expect(flag).toBeTruthy();
    expect(flag.extractedValue).toBe('₹2,52,000.00');
    expect(flag.suggestedValue).toMatch(/2,45,000\.00/);
    expect(flag.evidence[0].documentName).toBe('INV-2026-0002.pdf');
    expect(reviewCase.history.length).toBeGreaterThan(0);

    // Correct the field value
    const patch = await request(app)
      .patch(`/api/documents/${document.id}/extraction/fields`)
      .set(auth(token))
      .send({ fieldId: 'total_amount', value: '₹2,45,000.00' });
    expect(patch.status).toBe(200);
    expect(patch.body.extraction.flaggedCount).toBe(0);
    expect(patch.body.documentStatus).toBe('completed');
    const corrected = patch.body.extraction.fields.find((field: { id: string }) => field.id === 'total_amount');
    expect(corrected.value).toBe('₹2,45,000.00');
    expect(corrected.correctedBy).toBe('Test Reviewer');

    const validation = await request(app).get(`/api/documents/${document.id}/validation`).set(auth(token));
    expect(validation.body.verification).toBe('passed');
    expect(validation.body.results.some((row: { passed: boolean }) => row.passed)).toBe(true);
  });

  it('routes low-confidence fields to human review and records approval', async () => {
    const { token } = await registerAndLogin();
    extractMock.mockResolvedValue(invoiceAiResult('₹2,45,000.00', 70));

    const upload = await uploadPdf(token, 'INV-2026-0003.pdf');
    const { document, jobId } = upload.body.uploaded[0];
    await waitForJob(jobId);

    const reviews = await request(app).get('/api/reviews').set(auth(token));
    expect(reviews.body).toHaveLength(1);
    expect(reviews.body[0].flags.some((flag: { fieldId: string }) => flag.fieldId === 'vendor_tax_id')).toBe(true);

    const approved = await request(app)
      .post(`/api/documents/${document.id}/review`)
      .set(auth(token))
      .send({ decision: 'approved', comments: 'Confirmed GSTIN on the source invoice.' });
    expect(approved.status).toBe(200);
    expect(approved.body.decision).toBe('approved');

    const doc = await request(app).get(`/api/documents/${document.id}`).set(auth(token));
    expect(doc.body.status).toBe('verified');
    expect(doc.body.verification).toBe('passed');

    const queue = await request(app).get('/api/reviews').set(auth(token));
    expect(queue.body).toHaveLength(0);

    const decisions = await request(app).get('/api/reviews/decisions').set(auth(token));
    expect(decisions.body.decisions[document.id].decision).toBe('approved');
    expect(decisions.body.decisions[document.id].comments).toBe('Confirmed GSTIN on the source invoice.');

    const record = await prisma.reviewRecord.findFirstOrThrow({ where: { documentId: document.id } });
    expect(record.decision).toBe('approved');
  });

  it('rejects a document and marks it failed', async () => {
    const { token } = await registerAndLogin();
    extractMock.mockResolvedValue(invoiceAiResult('₹999,999.00'));
    const upload = await uploadPdf(token, 'INV-2026-0004.pdf');
    const { document, jobId } = upload.body.uploaded[0];
    await waitForJob(jobId);

    const rejected = await request(app)
      .post(`/api/documents/${document.id}/review`)
      .set(auth(token))
      .send({ decision: 'rejected', comments: 'Source document is unreadable.' });
    expect(rejected.status).toBe(200);
    const doc = await request(app).get(`/api/documents/${document.id}`).set(auth(token));
    expect(doc.body.status).toBe('failed');
    expect(doc.body.verification).toBe('failed');
  });

  it('retries a failed processing job after a Gemini failure', async () => {
    const { token } = await registerAndLogin();
    extractMock.mockRejectedValueOnce(new Error('Gemini quota exceeded'));
    const upload = await uploadPdf(token, 'INV-2026-0005.pdf');
    const { document, jobId } = upload.body.uploaded[0];
    const failed = await waitForJob(jobId);
    expect(failed.status).toBe('failed');
    expect(failed.error).toContain('quota');

    const doc = await request(app).get(`/api/documents/${document.id}`).set(auth(token));
    expect(doc.body.status).toBe('failed');

    extractMock.mockResolvedValue(invoiceAiResult());
    const retry = await request(app).post(`/api/pipeline/jobs/${jobId}/retry`).set(auth(token));
    expect(retry.status).toBe(202);
    const retried = await waitForJob(jobId);
    expect(retried.status).toBe('completed');
    expect(retried.attempts).toBe(2);

    const jobs = await request(app).get('/api/pipeline/jobs').set(auth(token));
    expect(jobs.body.items).toHaveLength(1);
    const pipeline = await request(app).get(`/api/documents/${document.id}/pipeline`).set(auth(token));
    expect(pipeline.body.job.status).toBe('completed');
    expect(pipeline.body.stages).toHaveLength(11);
  });
});

describe('authorization and isolation', () => {
  it('prevents one user from accessing another user’s documents', async () => {
    const owner = await registerAndLogin('owner@example.com', 'Owner');
    const intruder = await registerAndLogin('intruder@example.com', 'Intruder');
    const upload = await uploadPdf(owner.token, 'INV-2026-0006.pdf');
    const { document, jobId } = upload.body.uploaded[0];
    await waitForJob(jobId);

    const get = await request(app).get(`/api/documents/${document.id}`).set(auth(intruder.token));
    expect(get.status).toBe(404);
    const download = await request(app).get(`/api/documents/${document.id}/download`).set(auth(intruder.token));
    expect(download.status).toBe(404);
    const removal = await request(app).delete(`/api/documents/${document.id}`).set(auth(intruder.token));
    expect(removal.status).toBe(404);
    const extraction = await request(app).get(`/api/documents/${document.id}/extraction`).set(auth(intruder.token));
    expect(extraction.status).toBe(404);
    const list = await request(app).get('/api/documents').set(auth(intruder.token));
    expect(list.body.items).toHaveLength(0);
    const analytics = await request(app).get('/api/analytics/overview').set(auth(intruder.token));
    expect(analytics.body.summary.total).toBe(0);
    expect(await prisma.document.count()).toBe(1);
  });
});

describe('comparison, settings and error handling', () => {
  it('compares documents and returns real candidates', async () => {
    const { token } = await registerAndLogin();
    const first = await uploadPdf(token, 'INV-A.pdf');
    await waitForJob(first.body.uploaded[0].jobId);
    extractMock.mockResolvedValue({ ...invoiceAiResult(), fields: invoiceAiResult().fields.map((field) => (field.key === 'invoice_number' ? { ...field, value: 'INV-2026-0002' } : field)) });
    const second = await uploadPdf(token, 'INV-B.pdf');
    await waitForJob(second.body.uploaded[0].jobId);

    const candidates = await request(app).get('/api/validation/candidates').set(auth(token));
    expect(candidates.body.candidateIds).toHaveLength(2);
    const ids = [first.body.uploaded[0].document.id, second.body.uploaded[0].document.id];
    const compare = await request(app).get(`/api/validation/compare?ids=${ids.join(',')}`).set(auth(token));
    expect(compare.status).toBe(200);
    expect(compare.body.rows.length).toBe(8);
    expect(compare.body.summary.match).toBeGreaterThan(0);
    expect(compare.body.duplicates).toHaveLength(1);
    const tooFew = await request(app).get(`/api/validation/compare?ids=${ids[0]}`).set(auth(token));
    expect(tooFew.status).toBe(400);
  });

  it('persists settings and reports AI status without secrets', async () => {
    const { token } = await registerAndLogin();
    const initial = await request(app).get('/api/settings').set(auth(token));
    expect(initial.status).toBe(200);
    expect(initial.body.processing.confidenceThreshold).toBe(92);

    const updated = await request(app)
      .patch('/api/settings')
      .set(auth(token))
      .send({ processing: { confidenceThreshold: 85, targetedRetry: false } });
    expect(updated.status).toBe(200);
    expect(updated.body.processing.confidenceThreshold).toBe(85);
    expect(updated.body.processing.targetedRetry).toBe(false);

    const reloaded = await request(app).get('/api/settings').set(auth(token));
    expect(reloaded.body.processing.confidenceThreshold).toBe(85);

    const aiStatus = await request(app).get('/api/settings/ai-status').set(auth(token));
    expect(aiStatus.body.configured).toBe(true);
    expect(JSON.stringify(aiStatus.body)).not.toContain('test-gemini-key');

    const invalid = await request(app)
      .patch('/api/settings')
      .set(auth(token))
      .send({ processing: { confidenceThreshold: 500 } });
    expect(invalid.status).toBe(400);
  });

  it('returns consistent JSON errors and a health check', async () => {
    const { token } = await registerAndLogin();
    const missing = await request(app).get('/api/does-not-exist').set(auth(token));
    expect(missing.status).toBe(404);
    expect(missing.body.error.code).toBe('NOT_FOUND');

    const badId = await request(app).get('/api/documents/not-a-uuid').set(auth(token));
    expect(badId.status).toBe(400);
    expect(badId.body.error.code).toBe('VALIDATION_ERROR');

    const health = await request(app).get('/health');
    expect(health.status).toBe(200);
    expect(health.body.database).toBe('connected');
  });

  it('rejects uploads that exceed the size limit', async () => {
    const { token } = await registerAndLogin();
    const oversized = Buffer.concat([buildPdf('big'), Buffer.alloc(11 * 1024 * 1024)]);
    const response = await request(app)
      .post('/api/documents/upload')
      .set(auth(token))
      .attach('files', oversized, { filename: 'huge.pdf', contentType: 'application/pdf' });
    expect(response.status).toBe(400);
  });
});

describe('production-readiness workflows', () => {
  it('starts every new account completely empty with real profile identity', async () => {
    const { token, user } = await registerAndLogin('realuser@company.com', 'Real Engineer');
    const me = await request(app).get('/api/auth/me').set(auth(token));
    expect(me.status).toBe(200);
    expect(me.body.user.fullName).toBe('Real Engineer');
    expect(me.body.user.email).toBe('realuser@company.com');
    expect(JSON.stringify(me.body)).not.toContain('Alex Morgan');
    expect(JSON.stringify(me.body)).not.toContain('Deadpool');

    const docs = await request(app).get('/api/documents').set(auth(token));
    expect(docs.body.items).toHaveLength(0);
    const activities = await request(app).get('/api/activities').set(auth(token));
    expect(activities.body).toHaveLength(0);
    const analytics = await request(app).get('/api/analytics/overview').set(auth(token));
    expect(analytics.body.summary.total).toBe(0);
  });

  it('persists manual category corrections across document, extraction and analytics', async () => {
    const { token } = await registerAndLogin();
    classifyMock.mockResolvedValueOnce({
      documentType: 'Other',
      vendor: 'Meridian Institute',
      documentNumber: 'CERT-100',
      confidence: 52,
      language: 'en',
      summary: 'Training credential',
    });

    const upload = await uploadPdf(token, 'scan-01.pdf', 'General training record notes for completion.');
    const { document, jobId } = upload.body.uploaded[0];
    await waitForJob(jobId);

    const updated = await request(app)
      .patch(`/api/documents/${document.id}/category`)
      .set(auth(token))
      .send({ documentType: 'Certificate', reason: 'Verified completion certificate' });
    expect(updated.status).toBe(200);
    expect(updated.body.document.type).toBe('Certificate');
    expect(updated.body.document.classificationSource).toBe('manual');
    expect(updated.body.document.classificationNeedsReview).toBe(false);

    const fetched = await request(app).get(`/api/documents/${document.id}`).set(auth(token));
    expect(fetched.body.type).toBe('Certificate');
    const extraction = await request(app).get(`/api/documents/${document.id}/extraction`).set(auth(token));
    expect(extraction.body.documentType).toBe('Certificate');
    const analytics = await request(app).get('/api/analytics/overview').set(auth(token));
    expect(analytics.body.typeDistribution[0].name).toBe('Certificate');
  });

  it('safely deletes a document during active processing and cleans up files without recreating records', async () => {
    const { token } = await registerAndLogin();
    let releaseClassify: (() => void) | null = null;
    classifyMock.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          releaseClassify = () =>
            resolve({
              documentType: 'Invoice',
              vendor: 'Delayed Vendor',
              documentNumber: 'INV-999',
              confidence: 95,
              language: 'en',
              summary: 'Invoice',
            });
        }),
    );

    const upload = await uploadPdf(token, 'in-flight.pdf');
    expect(upload.status).toBe(201);
    const { document, jobId } = upload.body.uploaded[0];

    // Confirm duplicate job prevention while job is queued/processing.
    const dup = await request(app).post(`/api/documents/${document.id}/extract`).set(auth(token));
    expect(dup.status).toBe(202);
    expect(dup.body.alreadyRunning).toBe(true);
    expect(dup.body.job.id).toBe(jobId);

    const stored = await prisma.document.findUniqueOrThrow({ where: { id: document.id } });
    const filePath = path.resolve(env.uploadDir, stored.storagePath);

    // Wait briefly so worker enters classifyMock.
    await new Promise((resolve) => setTimeout(resolve, 150));

    // Delete while processing.
    const del = await request(app).delete(`/api/documents/${document.id}`).set(auth(token));
    expect(del.status).toBe(200);
    expect(del.body.deleted).toBe(true);

    // Release the in-flight mock and verify the worker does not recreate anything.
    releaseClassify?.();
    await new Promise((resolve) => setTimeout(resolve, 250));

    expect(await prisma.document.count({ where: { id: document.id } })).toBe(0);
    expect(await prisma.processingJob.count({ where: { documentId: document.id } })).toBe(0);
    await expect(fs.stat(filePath)).rejects.toThrow();
  });

  it('reports malformed PDFs as parsing errors distinct from Gemini errors', async () => {
    const { token } = await registerAndLogin();
    const corrupt = Buffer.from('%PDF-1.4\n1 0 obj\n<< /broken\n', 'latin1');
    const upload = await request(app)
      .post('/api/documents/upload')
      .set(auth(token))
      .attach('files', corrupt, { filename: 'corrupt.pdf', contentType: 'application/pdf' });
    expect(upload.status).toBe(201);
    const { jobId } = upload.body.uploaded[0];
    const failed = await waitForJob(jobId);
    expect(failed.status).toBe('failed');
    expect(failed.error).toContain('Unable to parse PDF document');
    expect(failed.error?.toLowerCase()).not.toContain('quota');
    expect(classifyMock).not.toHaveBeenCalled();
    expect(extractMock).not.toHaveBeenCalled();
  });
});
