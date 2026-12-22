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
import { extractDocumentText } from '../src/services/textExtraction.service.js';
import { cleanDbJson, cleanDbText, sanitizePgText } from '../src/utils/textSanitize.js';
import { AppError } from '../src/utils/errors.js';
import { prisma } from '../src/config/prisma.js';
import {
  app,
  auth,
  buildMultiPagePdf,
  buildPdf,
  buildPdfWithRawBytes,
  buildTinyJpeg,
  buildTinyPng,
  registerAndLogin,
  resetDatabase,
  waitForJob,
} from './helpers.js';

const classifyMock = vi.mocked(classifyDocument);
const extractMock = vi.mocked(extractDocument);

function certificateAiResult(overrides?: Partial<{ holder: string; certNum: string }>) {
  return {
    fields: [
      { key: 'certificate_title', value: 'Certificate of Completion', confidence: 98, evidence: 'Certificate of Completion', page: 1 },
      { key: 'certificate_number', value: overrides?.certNum ?? 'CERT-2026-0099', confidence: 97, evidence: 'Cert ID: CERT-2026-0099', page: 1 },
      { key: 'issue_date', value: '2026-06-15', confidence: 97, evidence: 'Issued on 2026-06-15', page: 1 },
      { key: 'expiry_date', value: '2028-06-15', confidence: 96, evidence: 'Valid until 2028-06-15', page: 1 },
      { key: 'status', value: 'Active', confidence: 95, evidence: 'Active', page: 1 },
      { key: 'holder_name', value: overrides?.holder ?? 'Jane Doe', confidence: 99, evidence: 'Awarded to Jane Doe', page: 1 },
      { key: 'qualification', value: 'Cloud Engineering Fundamentals', confidence: 96, evidence: 'Cloud Engineering Fundamentals', page: 1 },
      { key: 'registration_number', value: null, confidence: 0, evidence: null, page: 1 },
      { key: 'issuing_authority', value: 'SKCET Institute of Technology', confidence: 97, evidence: 'SKCET Institute of Technology', page: 1 },
      { key: 'jurisdiction', value: 'India', confidence: 95, evidence: 'Coimbatore, India', page: 1 },
      { key: 'verification_details', value: 'Authorized Signature', confidence: 94, evidence: 'Authorized Signature', page: 1 },
    ],
    missingFields: ['registration_number'],
    suspiciousValues: [] as Array<{ field: string; issue: string }>,
    summary: 'Certificate of completion issued by SKCET.',
  };
}

describe('UTF-8 PostgreSQL sanitization', () => {
  it('removes NUL bytes and unpaired surrogates while preserving legitimate Unicode and surrogate pairs', () => {
    const input = 'Technology \u0000SKCET\u0000, ₹2,45,000.00 €50 £10\t\n\uD83Dbad\uDC00 ✅ 📄';
    const { text, stats } = sanitizePgText(input);
    expect(text).toBe('Technology SKCET, ₹2,45,000.00 €50 £10\t\nbad ✅ 📄');
    expect(text).not.toContain('\u0000');
    expect(stats.nullBytesRemoved).toBe(2);
    expect(stats.loneSurrogatesRemoved).toBe(2);
    expect(stats.controlCharsRemoved).toBe(0);
    expect(stats.totalRemoved).toBe(4);
  });

  it('removes C0 control characters except tab, LF and CR', () => {
    const { text, stats } = sanitizePgText('A\x01B\x07C\x0BD\x1FE\tF\nG\r\nH');
    expect(text).toBe('ABCDE\tF\nG\r\nH');
    expect(stats.controlCharsRemoved).toBe(4);
  });

  it('recursively sanitizes JSON payloads and keys without altering primitives', () => {
    const cleaned = cleanDbJson({
      vendor: 'ACME\u0000 Corp',
      'bad\u0000key': ['ok', 'x\uD800y', null, 42, true],
      nested: { note: 'val\x08id' },
    });
    expect(cleaned).toEqual({
      vendor: 'ACME Corp',
      badkey: ['ok', 'xy', null, 42, true],
      nested: { note: 'valid' },
    });
    expect(cleanDbText(null)).toBeNull();
    expect(cleanDbText('a\u0000b')).toBe('ab');
  });
});

describe('textExtraction.service reliability', () => {
  it('sanitizes embedded NUL bytes from PDF content streams and records page stats', async () => {
    const raw = Buffer.from(
      'BT /F1 12 Tf 72 720 Td (Certificate of Completion awarded to Jane Doe at Technology \x00SKCET\x00) Tj ET',
      'latin1',
    );
    const pdf = buildPdfWithRawBytes(raw);
    const extracted = await extractDocumentText({ buffer: pdf, mimeType: 'application/pdf' });
    expect(extracted.method).toBe('pdf-text');
    expect(extracted.pages).toBe(1);
    expect(extracted.text).not.toContain('\u0000');
    expect(extracted.text).toContain('SKCET');
    expect(extracted.sanitization.nullBytesRemoved).toBeGreaterThanOrEqual(2);
    expect(extracted.pageResults).toHaveLength(1);
    expect(extracted.pageResults[0].pageNumber).toBe(1);
    expect(extracted.pageResults[0].sanitizedRemoved).toBeGreaterThanOrEqual(2);
  });

  it('extracts multi-page PDFs with traceable page-level summaries', async () => {
    const pdf = buildMultiPagePdf([
      'Certificate of Completion Page One awarded to Jane Doe by Meridian Academy.',
      'Verification Details Page Two Certificate Number CERT-2026-0099 Authorized Signature.',
    ]);
    const extracted = await extractDocumentText({ buffer: pdf, mimeType: 'application/pdf' });
    expect(extracted.method).toBe('pdf-text');
    expect(extracted.pages).toBe(2);
    expect(extracted.pageResults).toHaveLength(2);
    expect(extracted.pageResults[0].charCount).toBeGreaterThan(20);
    expect(extracted.pageResults[1].charCount).toBeGreaterThan(20);
    expect(extracted.text).toContain('CERT-2026-0099');
  });

  it('marks textless scanned PDFs as vision-only without failing', async () => {
    const pdf = buildPdf('');
    const extracted = await extractDocumentText({ buffer: pdf, mimeType: 'application/pdf' });
    expect(extracted.method).toBe('vision-only');
    expect(extracted.text).toBe('');
    expect(extracted.pages).toBe(1);
  });

  it('throws controlled DOCX_PARSE_FAILED for empty or corrupt DOCX buffers', async () => {
    await expect(
      extractDocumentText({
        buffer: Buffer.alloc(0),
        mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      }),
    ).rejects.toMatchObject({ code: 'DOCX_PARSE_FAILED' });

    await expect(
      extractDocumentText({
        buffer: Buffer.from('not a real docx zip archive'),
        mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      }),
    ).rejects.toMatchObject({ code: 'DOCX_PARSE_FAILED' });
  });

  it('handles corrupted image buffers safely without crashing the process', async () => {
    const corruptPng = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x01]);
    const extracted = await extractDocumentText({ buffer: corruptPng, mimeType: 'image/png' });
    expect(extracted.pages).toBe(1);
    expect(extracted.method).toBe('vision-only');
    expect(extracted.text).toBe('');
    expect(extracted.pageResults[0].error).toBeTruthy();
  });
});

describe('end-to-end pipeline regression tests', () => {
  beforeEach(async () => {
    await resetDatabase();
    classifyMock.mockReset();
    extractMock.mockReset();
  });

  it('processes a text-based certificate PDF containing NUL bytes without PostgreSQL 22021', async () => {
    const { token } = await registerAndLogin();
    classifyMock.mockResolvedValueOnce({
      documentType: 'Certificate',
      vendor: 'SKCET',
      documentNumber: 'CERT-2026-0099',
      confidence: 95,
      language: 'en',
      summary: 'Certificate of completion',
      reasoning: 'Contains Certificate of Completion and SKCET issuing organization.',
    });
    extractMock.mockResolvedValueOnce(certificateAiResult());

    const rawStream = Buffer.from(
      'BT /F1 12 Tf 72 720 Td (Certificate of Completion awarded to Jane Doe at Technology \x00SKCET\x00, Issued on 2026-06-15 Cert ID: CERT-2026-0099) Tj ET',
      'latin1',
    );
    const certPdf = buildPdfWithRawBytes(rawStream);

    const upload = await request(app)
      .post('/api/documents/upload')
      .set(auth(token))
      .attach('files', certPdf, { filename: 'certificate-nul.pdf', contentType: 'application/pdf' });
    expect(upload.status).toBe(201);
    const { document, jobId } = upload.body.uploaded[0];

    const job = await waitForJob(jobId);
    expect(job.status).toBe('completed');
    const stages = job.stages as Array<{
      id: string;
      status: string;
      output?: Record<string, unknown> | null;
      messages: Array<{ level: string; text: string }>;
    }>;
    const ocrStage = stages.find((s) => s.id === 'ocr');
    expect(ocrStage?.status).toBe('completed');
    expect(ocrStage?.output?.sanitizedCharactersRemoved).toBeGreaterThanOrEqual(2);
    expect(ocrStage?.messages.some((m) => m.level === 'warning' && m.text.includes('invalid control/encoding'))).toBe(true);

    const savedDoc = await prisma.document.findUniqueOrThrow({ where: { id: document.id } });
    expect(savedDoc.documentType).toBe('Certificate');
    expect(savedDoc.textContent).toContain('SKCET');
    expect(savedDoc.textContent).not.toContain('\u0000');

    const extraction = await request(app).get(`/api/documents/${document.id}/extraction`).set(auth(token));
    expect(extraction.status).toBe(200);
    expect(extraction.body.ready).toBe(true);
    expect(extraction.body.documentType).toBe('Certificate');
    expect(extraction.body.fields.find((f: { id: string }) => f.id === 'holder_name').value).toBe('Jane Doe');
  });

  it('processes a multi-page certificate PDF and preserves page summaries', async () => {
    const { token } = await registerAndLogin();
    classifyMock.mockResolvedValueOnce({
      documentType: 'Certificate',
      vendor: 'Meridian Academy',
      documentNumber: 'CERT-2026-0099',
      confidence: 96,
      language: 'en',
      summary: 'Multi-page certificate',
    });
    extractMock.mockResolvedValueOnce(certificateAiResult());

    const pdf = buildMultiPagePdf([
      'Certificate of Completion awarded to Jane Doe by Meridian Academy for Cloud Engineering.',
      'Certificate Number: CERT-2026-0099. Date of Issue: 2026-06-15. Authorized Signature.',
    ]);
    const upload = await request(app)
      .post('/api/documents/upload')
      .set(auth(token))
      .attach('files', pdf, { filename: 'multipage-cert.pdf', contentType: 'application/pdf' });
    expect(upload.status).toBe(201);
    const { document, jobId } = upload.body.uploaded[0];
    const job = await waitForJob(jobId);
    expect(job.status).toBe('completed');

    const docRes = await request(app).get(`/api/documents/${document.id}`).set(auth(token));
    expect(docRes.body.pages).toBe(2);
    const stages = job.stages as Array<{ id: string; output?: { pageSummaries?: unknown[] } }>;
    expect(stages.find((s) => s.id === 'ocr')?.output?.pageSummaries).toHaveLength(2);
  });

  it('sends scanned certificate PDFs to Gemini vision and classifies/extracts them', async () => {
    const { token } = await registerAndLogin();
    classifyMock.mockResolvedValueOnce({
      documentType: 'Certificate',
      vendor: 'Vision Institute',
      documentNumber: 'CERT-V-1',
      confidence: 94,
      language: 'en',
      summary: 'Scanned certificate',
    });
    extractMock.mockResolvedValueOnce(certificateAiResult({ certNum: 'CERT-V-1' }));

    const upload = await request(app)
      .post('/api/documents/upload')
      .set(auth(token))
      .attach('files', buildPdf(''), { filename: 'scanned-cert.pdf', contentType: 'application/pdf' });
    expect(upload.status).toBe(201);
    const { jobId } = upload.body.uploaded[0];
    const job = await waitForJob(jobId);
    expect(job.status).toBe('completed');
    expect(classifyMock.mock.calls[0][0].attachment?.mimeType).toBe('application/pdf');
    expect(extractMock.mock.calls[0][0].attachment?.mimeType).toBe('application/pdf');
    const stages = job.stages as Array<{ id: string; output?: { method?: string } }>;
    expect(stages.find((s) => s.id === 'ocr')?.output?.method).toBe('vision-only');
  });

  it('processes valid PNG and JPEG uploads through Gemini vision pipeline', async () => {
    const { token } = await registerAndLogin();
    classifyMock.mockResolvedValue({
      documentType: 'Certificate',
      vendor: 'Image Cert Corp',
      documentNumber: 'CERT-IMG-1',
      confidence: 92,
      language: 'en',
      summary: 'Image certificate',
    });
    extractMock.mockResolvedValue(certificateAiResult({ certNum: 'CERT-IMG-1' }));

    const pngUpload = await request(app)
      .post('/api/documents/upload')
      .set(auth(token))
      .attach('files', buildTinyPng(), { filename: 'cert.png', contentType: 'image/png' });
    expect(pngUpload.status).toBe(201);
    const pngJob = await waitForJob(pngUpload.body.uploaded[0].jobId);
    expect(pngJob.status).toBe('completed');

    const jpgUpload = await request(app)
      .post('/api/documents/upload')
      .set(auth(token))
      .attach('files', buildTinyJpeg(), { filename: 'cert.jpg', contentType: 'image/jpeg' });
    expect(jpgUpload.status).toBe(201);
    const jpgJob = await waitForJob(jpgUpload.body.uploaded[0].jobId);
    expect(jpgJob.status).toBe('completed');
  });

  it('sanitizes invalid Unicode/NUL bytes returned by Gemini before persisting extraction', async () => {
    const { token } = await registerAndLogin();
    classifyMock.mockResolvedValueOnce({
      documentType: 'Certificate',
      vendor: 'Uni\u0000Corp\uD800',
      documentNumber: 'C\u00001',
      confidence: 95,
      language: 'en',
      summary: 'Clean\u0000 summary',
    });
    extractMock.mockResolvedValueOnce({
      ...certificateAiResult({ holder: 'Jane\u0000 Doe\uDC00', certNum: 'C-1' }),
      summary: 'Summary\u0000 text',
      rawOutput: { note: 'bad\u0000val\uD800' },
    });

    const upload = await request(app)
      .post('/api/documents/upload')
      .set(auth(token))
      .attach('files', buildPdf('Certificate of Completion awarded to Jane Doe'), {
        filename: 'unicode-ai.pdf',
        contentType: 'application/pdf',
      });
    const { document, jobId } = upload.body.uploaded[0];
    const job = await waitForJob(jobId);
    expect(job.status).toBe('completed');

    const extraction = await request(app).get(`/api/documents/${document.id}/extraction`).set(auth(token));
    expect(extraction.status).toBe(200);
    expect(extraction.body.fields.find((f: { id: string }) => f.id === 'holder_name').value).toBe('Jane Doe');
  });

  it('routes empty extraction results to human review instead of silently verifying', async () => {
    const { token } = await registerAndLogin();
    classifyMock.mockResolvedValueOnce({
      documentType: 'Certificate',
      vendor: 'Empty Co',
      documentNumber: null,
      confidence: 91,
      language: 'en',
      summary: 'Empty extraction test',
    });
    extractMock.mockResolvedValueOnce({
      fields: [],
      missingFields: ['certificate_number', 'issue_date', 'holder_name'],
      suspiciousValues: [],
      summary: 'No readable fields found.',
    });

    const upload = await request(app)
      .post('/api/documents/upload')
      .set(auth(token))
      .attach('files', buildPdf('Certificate of Completion blank'), {
        filename: 'empty-extraction.pdf',
        contentType: 'application/pdf',
      });
    const { document, jobId } = upload.body.uploaded[0];
    const job = await waitForJob(jobId);
    expect(job.status).toBe('completed');

    const docRes = await request(app).get(`/api/documents/${document.id}`).set(auth(token));
    expect(docRes.body.status).toBe('pending_review');
    expect(docRes.body.verification).toBe('mismatch');
  });

  it('routes low-confidence classification to human review even when fields pass', async () => {
    const { token } = await registerAndLogin();
    classifyMock.mockResolvedValueOnce({
      documentType: 'Certificate',
      vendor: 'Ambiguous Org',
      documentNumber: 'CERT-2026-0099',
      confidence: 55,
      language: 'en',
      summary: 'Uncertain classification',
    });
    extractMock.mockResolvedValueOnce(certificateAiResult());

    const upload = await request(app)
      .post('/api/documents/upload')
      .set(auth(token))
      .attach('files', buildPdf('General notes document without strong indicators.'), {
        filename: 'low-conf-class.pdf',
        contentType: 'application/pdf',
      });
    const { document, jobId } = upload.body.uploaded[0];
    const job = await waitForJob(jobId);
    expect(job.status).toBe('completed');

    const docRes = await request(app).get(`/api/documents/${document.id}`).set(auth(token));
    expect(docRes.body.status).toBe('pending_review');
    expect(docRes.body.classificationNeedsReview).toBe(true);
  });

  it('persists structured AI_INVALID_KEY and AI_TIMEOUT errors cleanly in failed pipeline stage', async () => {
    const { token } = await registerAndLogin();
    classifyMock.mockRejectedValueOnce(
      new AppError(401, 'Gemini authentication failed.', 'AI_INVALID_KEY', { stage: 'gemini', httpStatus: 401 }),
    );
    const keyUpload = await request(app)
      .post('/api/documents/upload')
      .set(auth(token))
      .attach('files', buildPdf('Invoice 123'), { filename: 'bad-key.pdf', contentType: 'application/pdf' });
    const keyJob = await waitForJob(keyUpload.body.uploaded[0].jobId);
    expect(keyJob.status).toBe('failed');
    const keyStages = keyJob.stages as Array<{ id: string; status: string; output?: { code?: string } }>;
    expect(keyStages.find((s) => s.id === 'classification')?.output?.code).toBe('AI_INVALID_KEY');

    classifyMock.mockRejectedValueOnce(
      new AppError(504, 'Gemini model timed out.', 'AI_TIMEOUT', { stage: 'gemini', httpStatus: 504 }),
    );
    const timeoutUpload = await request(app)
      .post('/api/documents/upload')
      .set(auth(token))
      .attach('files', buildPdf('Invoice 456'), { filename: 'timeout.pdf', contentType: 'application/pdf' });
    const timeoutJob = await waitForJob(timeoutUpload.body.uploaded[0].jobId);
    expect(timeoutJob.status).toBe('failed');
    const timeoutStages = timeoutJob.stages as Array<{ id: string; output?: { code?: string } }>;
    expect(timeoutStages.find((s) => s.id === 'classification')?.output?.code).toBe('AI_TIMEOUT');
  });

  it('returns configured confidenceThreshold from validation endpoint and detects exact duplicates in compare', async () => {
    const { token } = await registerAndLogin();
    await request(app)
      .patch('/api/settings')
      .set(auth(token))
      .send({ processing: { confidenceThreshold: 87 } });

    classifyMock.mockResolvedValue({
      documentType: 'Certificate',
      vendor: 'Dup Org',
      documentNumber: 'CERT-DUP',
      confidence: 96,
      language: 'en',
      summary: 'Duplicate certificate',
    });
    extractMock.mockResolvedValue(certificateAiResult({ certNum: 'CERT-DUP' }));

    const pdf = buildPdf('Certificate of Completion awarded to Jane Doe CERT-DUP');
    const first = await request(app)
      .post('/api/documents/upload')
      .set(auth(token))
      .attach('files', pdf, { filename: 'dup-1.pdf', contentType: 'application/pdf' });
    await waitForJob(first.body.uploaded[0].jobId);

    const validation = await request(app)
      .get(`/api/documents/${first.body.uploaded[0].document.id}/validation`)
      .set(auth(token));
    expect(validation.status).toBe(200);
    expect(validation.body.confidenceThreshold).toBe(87);

    const second = await request(app)
      .post('/api/documents/upload')
      .set(auth(token))
      .attach('files', pdf, { filename: 'dup-2.pdf', contentType: 'application/pdf' });
    await waitForJob(second.body.uploaded[0].jobId);

    const ids = `${first.body.uploaded[0].document.id},${second.body.uploaded[0].document.id}`;
    const compare = await request(app).get(`/api/validation/compare?ids=${ids}`).set(auth(token));
    expect(compare.status).toBe(200);
    expect(compare.body.duplicateSummary.exact).toBe(1);
    expect(compare.body.duplicates[0].verdict).toBe('exact');
  });

  it('continues to Human Review and preserves extracted fields when Stage 9 targeted retry fails with 503', async () => {
    const { token } = await registerAndLogin();
    classifyMock.mockResolvedValueOnce({
      documentType: 'Invoice',
      vendor: 'Northwind Supply Co.',
      documentNumber: 'INV-2026-0503',
      confidence: 97,
      language: 'en',
      summary: 'Tax invoice',
      meta: {
        primaryModel: 'gemini-test-model',
        fallbackModel: 'gemini-fallback-test-model',
        modelUsed: 'gemini-test-model',
        fallbackUsed: false,
        attempts: 1,
        retryDurationMs: 0,
        finalOutcome: 'success',
      },
    });
    // Stage 5 succeeds with valid fields AND one low-confidence field (vendor_tax_id = 72%).
    extractMock.mockResolvedValueOnce({
      fields: [
        { key: 'invoice_number', value: 'INV-2026-0503', confidence: 98, evidence: 'INV-2026-0503', page: 1 },
        { key: 'issue_date', value: '2026-12-01', confidence: 97, evidence: '2026-12-01', page: 1 },
        { key: 'due_date', value: '2027-01-01', confidence: 96, evidence: null, page: 1 },
        { key: 'vendor_name', value: 'Northwind Supply Co.', confidence: 99, evidence: 'Northwind Supply Co.', page: 1 },
        { key: 'vendor_tax_id', value: '27AABCN1234F1Z5', confidence: 72, evidence: 'GSTIN blurry', page: 1 },
        { key: 'buyer_name', value: 'Summit Retail Group', confidence: 98, evidence: null, page: 1 },
        { key: 'subtotal', value: '₹1,00,000.00', confidence: 97, evidence: null, page: 1 },
        { key: 'tax_amount', value: '₹18,000.00', confidence: 97, evidence: null, page: 1 },
        { key: 'total_amount', value: '₹1,18,000.00', confidence: 98, evidence: null, page: 1 },
      ],
      missingFields: [],
      suspiciousValues: [],
      summary: 'Invoice from Northwind via fallback',
      meta: {
        primaryModel: 'gemini-test-model',
        fallbackModel: 'gemini-fallback-test-model',
        modelUsed: 'gemini-fallback-test-model',
        fallbackUsed: true,
        attempts: 4,
        retryDurationMs: 1200,
        finalOutcome: 'fallback_success',
        lastErrorCode: 'AI_SERVICE_UNAVAILABLE',
        lastHttpStatus: 503,
      },
    });
    // Stage 9 targeted retry fails with HTTP 503 after primary + fallback exhaustion.
    extractMock.mockRejectedValueOnce(
      new AppError(503, 'Both primary and fallback models are temporarily unavailable.', 'AI_SERVICE_UNAVAILABLE', {
        stage: 'gemini',
        primaryModel: 'gemini-test-model',
        fallbackModel: 'gemini-fallback-test-model',
        modelUsed: 'gemini-fallback-test-model',
        fallbackUsed: true,
        httpStatus: 503,
        errorCategory: 'AI_SERVICE_UNAVAILABLE',
        attempts: 6,
        retryDurationMs: 4200,
        finalOutcome: 'failed',
      }),
    );

    const upload = await request(app)
      .post('/api/documents/upload')
      .set(auth(token))
      .attach('files', buildPdf('Tax Invoice INV-2026-0503 Northwind Supply Co. Total INR 118000'), {
        filename: 'retry-503.pdf',
        contentType: 'application/pdf',
      });
    const { document, jobId } = upload.body.uploaded[0];
    const job = await waitForJob(jobId);

    // Pipeline MUST complete (not fail!) and continue through Stage 10 Human Review.
    expect(job.status).toBe('completed');
    const stages = job.stages as Array<{
      id: string;
      status: string;
      output?: Record<string, unknown> | null;
      messages: Array<{ level: string; text: string }>;
    }>;

    const extractStage = stages.find((s) => s.id === 'extraction');
    expect(extractStage?.status).toBe('completed');
    expect(extractStage?.output).toMatchObject({
      primaryModel: 'gemini-test-model',
      fallbackModel: 'gemini-fallback-test-model',
      modelUsed: 'gemini-fallback-test-model',
      fallbackUsed: true,
      attempts: 4,
      finalOutcome: 'fallback_success',
    });

    const retryStage = stages.find((s) => s.id === 'retry');
    expect(retryStage?.status).toBe('warning');
    expect(retryStage?.output).toMatchObject({
      primaryModel: 'gemini-test-model',
      fallbackModel: 'gemini-fallback-test-model',
      modelUsed: null,
      fallbackUsed: true,
      httpStatus: 503,
      errorCategory: 'AI_SERVICE_UNAVAILABLE',
      attempts: 6,
      retryDurationMs: 4200,
      finalOutcome: 'continued_to_review',
      unresolvedFields: ['vendor_tax_id'],
      preservedFieldsCount: 9,
    });
    expect(retryStage?.messages.some((m) => m.text.includes('Human Review'))).toBe(true);

    const reviewStage = stages.find((s) => s.id === 'review');
    expect(reviewStage?.status).toBe('warning');

    // Document routed to pending_review, NOT failed, NOT falsely verified!
    const docRes = await request(app).get(`/api/documents/${document.id}`).set(auth(token));
    expect(docRes.body.status).toBe('pending_review');
    expect(docRes.body.verification).toBe('flagged');

    // All previously extracted valid fields preserved AND actual fallback model recorded in DB.
    const extraction = await request(app).get(`/api/documents/${document.id}/extraction`).set(auth(token));
    expect(extraction.status).toBe(200);
    expect(extraction.body.ready).toBe(true);
    expect(extraction.body.model).toBe('gemini-fallback-test-model');
    expect(extraction.body.fields.find((f: { id: string }) => f.id === 'invoice_number').value).toBe('INV-2026-0503');
    expect(extraction.body.fields.find((f: { id: string }) => f.id === 'total_amount').value).toBe('₹1,18,000.00');
    const taxField = extraction.body.fields.find((f: { id: string }) => f.id === 'vendor_tax_id');
    expect(taxField.status).toBe('warning');
    expect(taxField.note).toContain('Targeted retry unavailable');

    const reviews = await request(app).get('/api/reviews').set(auth(token));
    expect(reviews.body).toHaveLength(1);
    expect(reviews.body[0].documentId).toBe(document.id);
    expect(reviews.body[0].flags.some((f: { fieldId: string }) => f.fieldId === 'vendor_tax_id')).toBe(true);
  });
});
