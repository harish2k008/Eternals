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
import { app, auth, buildPdf, registerAndLogin, resetDatabase, waitForJob } from './helpers.js';

const classifyMock = vi.mocked(classifyDocument);
const extractMock = vi.mocked(extractDocument);

beforeEach(async () => {
  await resetDatabase();
  classifyMock.mockReset();
  extractMock.mockReset();
});

describe('Human Verification allFields context', () => {
  it('returns both valid extracted fields and missing/flagged fields in allFields while keeping flags scoped and sensitive IDs masked', async () => {
    const owner = await registerAndLogin('allfields-owner@example.com', 'Owner');
    const intruder = await registerAndLogin('allfields-intruder@example.com', 'Intruder');

    // Certificate with missing required issue_date and valid holder/number/qualification/authority
    classifyMock.mockResolvedValueOnce({
      documentType: 'Certificate',
      vendor: 'Sri Krishna College',
      documentNumber: 'CERT-123456',
      confidence: 97,
      language: 'en',
      summary: 'Student certificate missing date',
    });
    extractMock.mockResolvedValueOnce({
      fields: [
        { key: 'certificate_title', value: 'Bonafide Certificate', confidence: 98, evidence: 'Bonafide Certificate', page: 1 },
        { key: 'certificate_number', value: 'CERT-123456', confidence: 97, evidence: 'CERT-123456', page: 1 },
        { key: 'issue_date', value: null, confidence: 0, evidence: null, page: 1 },
        { key: 'holder_name', value: 'Harish', confidence: 99, evidence: 'Name: Harish', page: 1 },
        { key: 'qualification', value: 'AI & Data Science', confidence: 98, evidence: 'Dept: AI & Data Science', page: 1 },
        { key: 'issuing_authority', value: 'Sri Krishna College', confidence: 97, evidence: 'Sri Krishna College', page: 1 },
      ],
      missingFields: ['issue_date'],
      suspiciousValues: [],
      summary: 'Student document for Harish.',
    });

    const up = await request(app)
      .post('/api/documents/upload')
      .set(auth(owner.token))
      .attach('files', buildPdf('Bonafide Certificate Harish CERT-123456 AI & Data Science'), {
        filename: 'harish-doc.pdf',
        contentType: 'application/pdf',
      });
    expect(up.status).toBe(201);
    await waitForJob(up.body.uploaded[0].jobId);

    const queue = await request(app).get('/api/reviews').set(auth(owner.token));
    expect(queue.status).toBe(200);
    expect(queue.body).toHaveLength(1);
    const reviewCase = queue.body[0];

    // flags remains strictly flagged/missing items for backwards compatibility
    expect(reviewCase.flags.map((f: { fieldId: string }) => f.fieldId)).toEqual(['issue_date']);
    expect(reviewCase.canAccept).toBe(false);

    // allFields includes EVERY extracted field alongside the missing field
    const byId = new Map<string, { extractedValue: string; status: string; needsAttention: boolean }>(
      reviewCase.allFields.map((f: { fieldId: string; extractedValue: string; status: string; needsAttention: boolean }) => [
        f.fieldId,
        f,
      ]),
    );
    expect(byId.get('holder_name')?.extractedValue).toBe('Harish');
    expect(byId.get('holder_name')?.status).toBe('validated');
    expect(byId.get('holder_name')?.needsAttention).toBe(false);
    expect(byId.get('certificate_number')?.extractedValue).toBe('CERT-123456');
    expect(byId.get('qualification')?.extractedValue).toBe('AI & Data Science');
    expect(byId.get('issue_date')?.extractedValue).toBe('Missing');
    expect(byId.get('issue_date')?.status).toBe('missing');
    expect(byId.get('issue_date')?.needsAttention).toBe(true);

    // Unauthorized user sees empty queue
    const intruderQueue = await request(app).get('/api/reviews').set(auth(intruder.token));
    expect(intruderQueue.body).toHaveLength(0);
  });

  it('masks Aadhaar number in both flags and allFields on Identity Document review cases', async () => {
    const { token } = await registerAndLogin('allfields-aadhaar@example.com', 'ID Reviewer');
    classifyMock.mockResolvedValueOnce({
      documentType: 'Identity Document',
      vendor: 'UIDAI',
      documentNumber: '1234 5678 9012',
      confidence: 98,
      language: 'en',
      summary: 'Aadhaar card',
    });
    extractMock.mockResolvedValueOnce({
      fields: [
        { key: 'document_number', value: '1234 5678 9012', confidence: 98, evidence: '1234 5678 9012', page: 1 },
        { key: 'id_type', value: 'Aadhaar', confidence: 99, evidence: 'Aadhaar', page: 1 },
        { key: 'holder_name', value: 'Aarav', confidence: 99, evidence: 'Aarav', page: 1 },
        { key: 'date_of_birth', value: '2001-01-15', confidence: 97, evidence: '15/01/2001', page: 1 },
      ],
      missingFields: [],
      suspiciousValues: [],
      summary: 'Aadhaar identity card.',
    });

    const up = await request(app)
      .post('/api/documents/upload')
      .set(auth(token))
      .attach('files', buildPdf('Aadhaar 1234 5678 9012 Aarav'), {
        filename: 'aadhaar.pdf',
        contentType: 'application/pdf',
      });
    await waitForJob(up.body.uploaded[0].jobId);

    const queue = await request(app).get('/api/reviews').set(auth(token));
    expect(queue.body).toHaveLength(1);
    expect(JSON.stringify(queue.body)).toContain('**** **** 9012');
    expect(JSON.stringify(queue.body)).not.toContain('1234 5678 9012');
    const holder = queue.body[0].allFields.find((f: { fieldId: string }) => f.fieldId === 'holder_name');
    expect(holder.extractedValue).toBe('Aarav');
  });
});
