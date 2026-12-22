import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/services/gemini.service.js', () => ({
  classifyDocument: vi.fn(),
  extractDocument: vi.fn(),
  transcribeDocumentImage: vi.fn(),
  isGeminiConfigured: vi.fn(() => true),
  getGeminiModel: vi.fn(() => 'gemini-test-model'),
  getGeminiFallbackModel: vi.fn(() => 'gemini-fallback-test-model'),
}));

import { classifyDocument, extractDocument, transcribeDocumentImage } from '../src/services/gemini.service.js';
import { prisma } from '../src/config/prisma.js';
import { assessRecognizedTextQuality } from '../src/utils/textQuality.js';
import { preprocessImageForRecognition } from '../src/services/imagePreprocess.service.js';
import {
  app,
  auth,
  buildTinyPng,
  registerAndLogin,
  resetDatabase,
  waitForJob,
} from './helpers.js';

const classifyMock = vi.mocked(classifyDocument);
const extractMock = vi.mocked(extractDocument);
const transcribeMock = vi.mocked(transcribeDocumentImage);

async function buildReadableImage(ext: 'png' | 'jpg', label: string): Promise<Buffer> {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'eternals-hw-'));
  try {
    const outPath = path.join(tmpDir, `sample.${ext}`);
    const script = [
      'import cv2, numpy as np, sys',
      'img = np.full((600, 900, 3), (235, 233, 228), dtype=np.uint8)',
      'lines = [sys.argv[2], "Date: 19/12/26", "Name: Priya Nair", "Action: Prepare prototype demo for review", "Subject: Verified handwritten record", "Institution: Engineering College"]',
      'for i, line in enumerate(lines):',
      '    cv2.putText(img, line, (40, 90 + i * 85), cv2.FONT_HERSHEY_SIMPLEX, 1.0, (10, 10, 25), 3)',
      'cv2.imwrite(sys.argv[1], img)',
    ].join('\n');
    execFileSync('python', ['-c', script, outPath, label]);
    return await fs.readFile(outPath);
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
}

beforeEach(async () => {
  await resetDatabase();
  classifyMock.mockReset();
  extractMock.mockReset();
  transcribeMock.mockReset();
  transcribeMock.mockResolvedValue({
    containsHandwriting: false,
    transcribedText: null,
    handwritingUncertainty: [],
  });
});

describe('Handwritten English document extraction & Records persistence', () => {
  it('1. Clear handwritten note image is transcribed, stored in DB, not auto-rejected, and persists across refresh', async () => {
    const { token } = await registerAndLogin();
    const noteText = 'Project Meeting Notes\nDate: 19/12/26\nOwner: Priya Nair\nAction: Prepare prototype demo for review.';
    classifyMock.mockResolvedValueOnce({
      documentType: 'Other',
      vendor: null,
      documentNumber: null,
      confidence: 94,
      language: 'en',
      summary: 'Handwritten project meeting note.',
    });
    extractMock.mockResolvedValueOnce({
      fields: [
        { key: 'reference_number', value: null, confidence: 0, evidence: null, page: 1 },
        { key: 'document_date', value: '19/12/26', confidence: 95, evidence: 'Date: 19/12/26', page: 1 },
        { key: 'category', value: 'Meeting Notes', confidence: 92, evidence: 'Project Meeting Notes', page: 1 },
        { key: 'department', value: null, confidence: 0, evidence: null, page: 1 },
        { key: 'title', value: 'Project Meeting Notes', confidence: 96, evidence: 'Project Meeting Notes', page: 1 },
        { key: 'owner', value: 'Priya Nair', confidence: 95, evidence: 'Owner: Priya Nair', page: 1 },
        { key: 'total_value', value: null, confidence: 0, evidence: null, page: 1 },
        { key: 'status', value: null, confidence: 0, evidence: null, page: 1 },
      ],
      containsHandwriting: true,
      transcribedText: noteText,
      handwritingUncertainty: [],
      missingFields: ['reference_number', 'department', 'total_value', 'status'],
      suspiciousValues: [],
      summary: 'Handwritten meeting notes by Priya Nair.',
    });

    const sharpNote = await buildReadableImage('png', 'Project Meeting Notes');
    const upload = await request(app)
      .post('/api/documents/upload')
      .set(auth(token))
      .attach('files', sharpNote, { filename: 'handwritten-note.png', contentType: 'image/png' });
    expect(upload.status).toBe(201);
    const { document, jobId } = upload.body.uploaded[0];
    await waitForJob(jobId);

    const ext1 = await request(app).get(`/api/documents/${document.id}/extraction`).set(auth(token));
    expect(ext1.status).toBe(200);
    expect(ext1.body.containsHandwriting).toBe(true);
    expect(ext1.body.rawText).toBe(noteText);
    expect(ext1.body.hasUnreadableMarkers).toBe(false);
    expect(ext1.body.workflowState).toBe('APPROVED');

    // Persisted after refresh
    const ext2 = await request(app).get(`/api/documents/${document.id}/extraction`).set(auth(token));
    expect(ext2.body.rawText).toBe(noteText);
    const dbDoc = await prisma.document.findUniqueOrThrow({ where: { id: document.id } });
    expect(dbDoc.textContent).toBe(noteText);
  });

  it('2. Handwritten OD letter & college permission letter images extract full text and support Accept', async () => {
    const { token } = await registerAndLogin();
    const odText =
      'To: Head of the Department\nSubject: Permission Letter for on-duty\nDate: 19/12/26\nStudents: Harini E S, Divya K\nKindly grant us on-duty permission for the hackathon.';
    classifyMock.mockResolvedValueOnce({
      documentType: 'Form',
      vendor: 'Sri Krishna College of Engineering and Technology',
      documentNumber: null,
      confidence: 92,
      language: 'en',
      summary: 'Handwritten OD letter addressed to HOD.',
      reasoning: 'Handwritten on-duty permission letter.',
    });
    extractMock.mockResolvedValueOnce({
      fields: [
        { key: 'form_number', value: null, confidence: 0, evidence: null, page: 1 },
        { key: 'form_type', value: 'Permission Letter for on-duty', confidence: 97, evidence: 'Permission Letter for on-duty', page: 1 },
        { key: 'submission_date', value: '19/12/26', confidence: 95, evidence: '19/12/26', page: 1 },
        { key: 'reference_number', value: null, confidence: 0, evidence: null, page: 1 },
        { key: 'applicant_name', value: 'Harini E S, Divya K', confidence: 94, evidence: 'Harini E S, Divya K', page: 1 },
        { key: 'tax_id', value: null, confidence: 0, evidence: null, page: 1 },
        { key: 'contact_email', value: null, confidence: 0, evidence: null, page: 1 },
        { key: 'declared_value', value: null, confidence: 0, evidence: null, page: 1 },
      ],
      containsHandwriting: true,
      transcribedText: odText,
      handwritingUncertainty: [],
      missingFields: [],
      suspiciousValues: [],
      summary: 'Handwritten on-duty permission letter.',
    });

    const sharpOd = await buildReadableImage('jpg', 'Permission Letter for on-duty');
    const upload = await request(app)
      .post('/api/documents/upload')
      .set(auth(token))
      .attach('files', sharpOd, { filename: 'handwritten-od.jpg', contentType: 'image/jpeg' });
    expect(upload.status).toBe(201);
    const { document, jobId } = upload.body.uploaded[0];
    await waitForJob(jobId);

    const ext = await request(app).get(`/api/documents/${document.id}/extraction`).set(auth(token));
    expect(ext.body.containsHandwriting).toBe(true);
    expect(ext.body.rawText).toContain('Kindly grant us on-duty permission');
    expect(ext.body.workflowState).toBe('APPROVED');
  });

  it('3. Poor-quality handwriting with [unreadable] markers routes to Human Verification with specific reason (not auto-rejected)', async () => {
    const { token } = await registerAndLogin();
    const partialText =
      'College Permission Letter\nDate: 19/12/26\nName: Rohan [unreadable]\nReason: Attending [unreadable] seminar.';
    classifyMock.mockResolvedValueOnce({
      documentType: 'Form',
      vendor: 'Engineering College',
      documentNumber: null,
      confidence: 88,
      language: 'en',
      summary: 'Partially readable handwritten permission letter.',
      reasoning: 'Handwritten college permission letter.',
    });
    const hwExtract = {
      fields: [
        { key: 'form_number', value: null, confidence: 0, evidence: null, page: 1 },
        { key: 'form_type', value: 'College Permission Letter', confidence: 95, evidence: 'College Permission Letter', page: 1 },
        { key: 'submission_date', value: '19/12/26', confidence: 93, evidence: '19/12/26', page: 1 },
        { key: 'reference_number', value: null, confidence: 0, evidence: null, page: 1 },
        { key: 'applicant_name', value: 'Rohan', confidence: 94, evidence: 'Rohan [unreadable]', page: 1 },
        { key: 'tax_id', value: null, confidence: 0, evidence: null, page: 1 },
        { key: 'contact_email', value: null, confidence: 0, evidence: null, page: 1 },
        { key: 'declared_value', value: null, confidence: 0, evidence: null, page: 1 },
      ],
      containsHandwriting: true,
      transcribedText: partialText,
      handwritingUncertainty: [
        { excerpt: 'Rohan [unreadable]', reason: 'Surname is smudged and illegible.' },
      ],
      missingFields: [],
      suspiciousValues: [],
      summary: 'Handwritten permission letter with illegible surname.',
    };
    extractMock.mockResolvedValueOnce(hwExtract).mockResolvedValueOnce(hwExtract);

    const upload = await request(app)
      .post('/api/documents/upload')
      .set(auth(token))
      .attach('files', buildTinyPng(), { filename: 'poor-handwriting.png', contentType: 'image/png' });
    const { document, jobId } = upload.body.uploaded[0];
    await waitForJob(jobId);

    const docRes = await request(app).get(`/api/documents/${document.id}`).set(auth(token));
    expect(docRes.body.status).toBe('pending_review');
    expect(docRes.body.workflowState).toBe('PENDING_REVIEW');

    const queue = await request(app).get('/api/reviews').set(auth(token));
    expect(queue.body).toHaveLength(1);
    expect(queue.body[0].attentionReasons.some((r: string) => r.includes('[unreadable]'))).toBe(true);
    expect(queue.body[0].attentionReasons.some((r: string) => r.includes('Surname is smudged'))).toBe(true);

    // Reviewer inspects original image & can Accept
    const accept = await request(app)
      .post(`/api/documents/${document.id}/review`)
      .set(auth(token))
      .send({ decision: 'approved', comments: 'Confirmed student name from original image.' });
    expect(accept.status).toBe(200);
    expect(accept.body.finalized).toBe(true);
    expect(accept.body.workflowState).toBe('APPROVED');

    const ext = await request(app).get(`/api/documents/${document.id}/extraction`).set(auth(token));
    expect(ext.body.hasUnreadableMarkers).toBe(true);
    expect(ext.body.rawText).toContain('[unreadable]');
    expect(ext.body.handwritingUncertainty).toHaveLength(1);
  });

  it('4. Mixed printed + handwritten form extracts names, dates, and full transcription accurately', async () => {
    const { token } = await registerAndLogin();
    const mixedText = 'REGISTRATION FORM (Printed)\nApplicant Name: Kavya Menon (handwritten)\nDate: 20/12/26 (handwritten)\nForm No: REG-204';
    classifyMock.mockResolvedValueOnce({
      documentType: 'Form',
      vendor: 'City Institute',
      documentNumber: 'REG-204',
      confidence: 95,
      language: 'en',
      summary: 'Mixed printed and handwritten registration form.',
    });
    extractMock.mockResolvedValueOnce({
      fields: [
        { key: 'form_number', value: 'REG-204', confidence: 97, evidence: 'Form No: REG-204', page: 1 },
        { key: 'form_type', value: 'Registration Form', confidence: 96, evidence: 'REGISTRATION FORM', page: 1 },
        { key: 'submission_date', value: '20/12/26', confidence: 94, evidence: '20/12/26', page: 1 },
        { key: 'reference_number', value: null, confidence: 0, evidence: null, page: 1 },
        { key: 'applicant_name', value: 'Kavya Menon', confidence: 95, evidence: 'Kavya Menon', page: 1 },
        { key: 'tax_id', value: null, confidence: 0, evidence: null, page: 1 },
        { key: 'contact_email', value: null, confidence: 0, evidence: null, page: 1 },
        { key: 'declared_value', value: null, confidence: 0, evidence: null, page: 1 },
      ],
      containsHandwriting: true,
      transcribedText: mixedText,
      handwritingUncertainty: [],
      missingFields: [],
      suspiciousValues: [],
      summary: 'Mixed printed and handwritten registration form.',
    });

    const sharpMixed = await buildReadableImage('jpg', 'REGISTRATION FORM REG-204');
    const upload = await request(app)
      .post('/api/documents/upload')
      .set(auth(token))
      .attach('files', sharpMixed, { filename: 'mixed-form.jpeg', contentType: 'image/jpeg' });
    const { document, jobId } = upload.body.uploaded[0];
    await waitForJob(jobId);

    const ext = await request(app).get(`/api/documents/${document.id}/extraction`).set(auth(token));
    expect(ext.body.containsHandwriting).toBe(true);
    expect(ext.body.rawText).toBe(mixedText);
    expect(ext.body.fields.find((f: { id: string }) => f.id === 'applicant_name')?.value).toBe('Kavya Menon');
    expect(ext.body.fields.find((f: { id: string }) => f.id === 'submission_date')?.value).toBe('20/12/26');
    expect(ext.body.workflowState).toBe('APPROVED');
  });

  it('5. Detects real OCR symbol noise (images.jpg failure mode) and accepts clean handwritten English', () => {
    const liveNoise =
      'S 7 : g 7 V\n7 & S 4\n&/ § i § & b,\n§ Gg § 3 f\n& E8 § SRA\nSSE Fed\nFEATS\n&§F @ al Sod\nFefss ss\nv4 7 2/ & J ’ :\n/ /a/ & g s |\naA\n/ Via 0 § / i\n/ / / i ye [';
    const noiseReport = assessRecognizedTextQuality(liveNoise);
    expect(noiseReport.isGarbage).toBe(true);
    expect(noiseReport.isReadable).toBe(false);
    expect(noiseReport.reason).toBeTruthy();

    const realOdText =
      'Permission Letter for on-duty\n\nFrom\nHarini E S, Divya K, Sandeep, John, Pawan kumar, Balaji\n25EC145, 25EC114, 25EC159, 25EC146, 25EC106 (S)\nB.E, ECE,\nSri Krishna College of Engineering and Technology,\nKuniamuthur.\n\nTo\nThe HOD,\nDepartment of ECE,\nSKCET,\nKuniamuthur.\n\nRespected Mam,\nSub: Request for On-Duty permission to attend workshop.';
    const cleanReport = assessRecognizedTextQuality(realOdText);
    expect(cleanReport.isGarbage).toBe(false);
    expect(cleanReport.isReadable).toBe(true);

    const unclearReport = assessRecognizedTextQuality('Case management notes.\nDate: 19/12/26\nReviewed by [Unclear] department.');
    expect(unclearReport.isReadable).toBe(true);
    expect(unclearReport.hasUnclearMarkers).toBe(true);
  });

  it('6. Preprocesses an image into a separate temporary copy without modifying the original file', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'eternals-prep-test-'));
    try {
      const origPath = path.join(tmpDir, 'original.png');
      const script = [
        'import cv2, numpy as np, sys',
        'img = np.full((400, 600, 3), (235, 233, 228), dtype=np.uint8)',
        'cv2.putText(img, "Handwritten Test Note", (30, 200), cv2.FONT_HERSHEY_SIMPLEX, 1.0, (20, 20, 35), 2)',
        'cv2.imwrite(sys.argv[1], img)',
      ].join('\n');
      execFileSync('python', ['-c', script, origPath]);
      const originalBytesBefore = await fs.readFile(origPath);

      const prep = await preprocessImageForRecognition(origPath, originalBytesBefore, 'image/png');
      const originalBytesAfter = await fs.readFile(origPath);

      expect(prep.buffer.length).toBeGreaterThan(0);
      expect(originalBytesAfter.equals(originalBytesBefore)).toBe(true);
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });

  it('7. Discards noisy OCR/vision garbage, never saves random symbols, and routes to Human Verification with exact reason', async () => {
    const { token } = await registerAndLogin();
    const symbolNoise = 'S 7 : g 7 V\n7 & S 4\n&/ § i § & b,\n§ Gg § 3 f';

    transcribeMock.mockResolvedValueOnce({
      containsHandwriting: true,
      transcribedText: symbolNoise,
      handwritingUncertainty: [{ excerpt: 'S 7 : g 7 V', reason: 'Unreadable handwriting strokes.' }],
    });
    classifyMock.mockResolvedValueOnce({
      documentType: 'Other',
      vendor: null,
      documentNumber: null,
      confidence: 80,
      language: 'en',
      summary: 'Handwritten note that could not be read.',
    });
    const noisyExtract = {
      fields: [
        { key: 'title', value: 'Handwritten note', confidence: 90, evidence: 'Note', page: 1 },
      ],
      containsHandwriting: true,
      transcribedText: symbolNoise,
      handwritingUncertainty: [{ excerpt: 'S 7 : g 7 V', reason: 'Illegible symbols.' }],
      missingFields: [],
      suspiciousValues: [],
      summary: 'Handwritten note with illegible symbols.',
    };
    extractMock.mockResolvedValueOnce(noisyExtract).mockResolvedValueOnce(noisyExtract);

    const img = await buildReadableImage('png', 'Noise Test Note');
    const upload = await request(app)
      .post('/api/documents/upload')
      .set(auth(token))
      .attach('files', img, { filename: 'noisy-handwriting.png', contentType: 'image/png' });
    const { document, jobId } = upload.body.uploaded[0];
    await waitForJob(jobId);

    const docRes = await request(app).get(`/api/documents/${document.id}`).set(auth(token));
    expect(docRes.body.status).toBe('pending_review');
    expect(docRes.body.workflowState).toBe('PENDING_REVIEW');

    // Meaningless symbol noise must NEVER be saved as verified text.
    const ext = await request(app).get(`/api/documents/${document.id}/extraction`).set(auth(token));
    expect(ext.body.rawText).toBeNull();

    const queue = await request(app).get('/api/reviews').set(auth(token));
    expect(queue.body).toHaveLength(1);
    expect(queue.body[0].attentionReasons).toContain(
      'Handwritten content could not be reliably recognized. Manual inspection is required.',
    );
  });

  it('8. Uses dedicated vision transcription over sparse/noisy OCR when handwriting is readable', async () => {
    const { token } = await registerAndLogin();
    const cleanParagraph =
      'Case Management Notes\n1. Open a new review case for each uploaded document.\n2. Attach source evidence and page numbers.\n3. Confirm unclear entries marked [Unclear] against the scan.';

    transcribeMock.mockResolvedValueOnce({
      containsHandwriting: true,
      transcribedText: cleanParagraph,
      handwritingUncertainty: [],
    });
    classifyMock.mockResolvedValueOnce({
      documentType: 'Other',
      vendor: null,
      documentNumber: null,
      confidence: 92,
      language: 'en',
      summary: 'Handwritten case management notes.',
    });
    const extResp = {
      fields: [
        { key: 'title', value: 'Case Management Notes', confidence: 95, evidence: 'Case Management Notes', page: 1 },
      ],
      containsHandwriting: true,
      transcribedText: null, // Even if extractDocument omits transcribedText, dedicated pass result is preserved!
      handwritingUncertainty: [],
      missingFields: [],
      suspiciousValues: [],
      summary: 'Handwritten case management notes.',
    };
    extractMock.mockResolvedValueOnce(extResp).mockResolvedValueOnce(extResp);

    const img = buildTinyPng();
    const upload = await request(app)
      .post('/api/documents/upload')
      .set(auth(token))
      .attach('files', img, { filename: 'case-notes.png', contentType: 'image/png' });
    const { document, jobId } = upload.body.uploaded[0];
    await waitForJob(jobId);

    const ext = await request(app).get(`/api/documents/${document.id}/extraction`).set(auth(token));
    expect(ext.body.rawText).toBe(cleanParagraph);
    expect(ext.body.hasUnreadableMarkers).toBe(true);
    expect(transcribeMock).toHaveBeenCalledTimes(1);
  });
});
