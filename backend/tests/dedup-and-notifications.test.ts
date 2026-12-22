import crypto from 'node:crypto';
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
  buildTinyJpeg,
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
    vendor: 'Acme Institute',
    documentNumber: 'CERT-2026-42',
    confidence: 96,
    language: 'en',
    summary: 'Certificate of completion',
  };
}

function certExtraction(overrides?: { certNumConf?: number; issuerConf?: number; certNum?: string | null; issueDate?: string | null }) {
  return {
    fields: [
      { key: 'certificate_title', value: 'Completion Certificate', confidence: 98, evidence: 'Completion Certificate', page: 1 },
      {
        key: 'certificate_number',
        value: overrides?.certNum === undefined ? 'CERT-2026-42' : overrides.certNum,
        confidence: overrides?.certNumConf ?? 97,
        evidence: 'CERT-2026-42',
        page: 1,
      },
      {
        key: 'issue_date',
        value: overrides?.issueDate === undefined ? '2026-08-05' : overrides.issueDate,
        confidence: 96,
        evidence: '2026-08-05',
        page: 1,
      },
      { key: 'expiry_date', value: null, confidence: 0, evidence: null, page: 1 },
      { key: 'status', value: 'Active', confidence: 95, evidence: 'Active', page: 1 },
      { key: 'holder_name', value: 'Jane Doe', confidence: 97, evidence: 'Jane Doe', page: 1 },
      { key: 'qualification', value: 'Full Stack', confidence: 96, evidence: 'Full Stack', page: 1 },
      { key: 'registration_number', value: null, confidence: 0, evidence: null, page: 1 },
      {
        key: 'issuing_authority',
        value: 'Acme Institute',
        confidence: overrides?.issuerConf ?? 96,
        evidence: 'Acme Institute',
        page: 1,
      },
      { key: 'jurisdiction', value: 'India', confidence: 95, evidence: 'India', page: 1 },
      { key: 'verification_details', value: 'Authorized', confidence: 95, evidence: 'Authorized', page: 1 },
    ],
    missingFields: ['expiry_date', 'registration_number'],
    suspiciousValues: [] as Array<{ field: string; issue: string }>,
    summary: 'Certificate issued by Acme Institute.',
  };
}

function sha256Hex(buffer: Buffer): string {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

/** Upload helper that attaches an image buffer with the given filename and MIME type. */
function uploadImage(token: string, buffer: Buffer, filename: string, contentType = 'image/png') {
  return request(app)
    .post('/api/documents/upload')
    .set(auth(token))
    .attach('files', buffer, { filename, contentType });
}

beforeEach(async () => {
  await resetDatabase();
  classifyMock.mockReset();
  extractMock.mockReset();
  classifyMock.mockResolvedValue(certClassification());
  extractMock.mockResolvedValue(certExtraction());
});

describe('SHA-256 duplicate image detection', () => {
  it('stores SHA-256 hash on first image upload and creates exactly one record', async () => {
    const { token, user } = await registerAndLogin();
    const png = buildTinyPng();
    const expectedHash = sha256Hex(png);

    const res = await uploadImage(token, png, 'first.png', 'image/png');
    expect(res.status).toBe(201);
    expect(res.body.uploaded).toHaveLength(1);
    const { document, jobId } = res.body.uploaded[0];
    await waitForJob(jobId);

    const rows = await prisma.document.findMany({ where: { userId: user.id } });
    expect(rows).toHaveLength(1);
    expect(rows[0].id).toBe(document.id);
    expect(rows[0].checksum).toBe(expectedHash);
    expect(rows[0].imageSha256).toBe(expectedHash);
    expect(classifyMock).toHaveBeenCalledTimes(1);
    expect(extractMock).toHaveBeenCalledTimes(1);
  });

  it('rejects uploading the exact same image again (even renamed) without running OCR/AI or exposing paths', async () => {
    const { token, user } = await registerAndLogin();
    const png = buildTinyPng();
    const expectedHash = sha256Hex(png);

    const first = await uploadImage(token, png, 'original.png', 'image/png');
    expect(first.status).toBe(201);
    const originalId = first.body.uploaded[0].document.id;
    await waitForJob(first.body.uploaded[0].jobId);

    classifyMock.mockClear();
    extractMock.mockClear();

    const second = await uploadImage(token, png, 'renamed-copy.png', 'image/png');
    expect(second.status).toBe(409);
    expect(second.body.error.code).toBe('DUPLICATE_IMAGE');
    expect(second.body.error.message).toBe('Duplicate image detected. This image has already been uploaded.');
    expect(second.body.error.details).toMatchObject({
      duplicate: true,
      existingDocumentId: originalId,
      existingDocumentName: 'original.png',
      checksum: expectedHash,
    });
    expect(JSON.stringify(second.body)).not.toContain('storagePath');
    expect(JSON.stringify(second.body)).not.toContain(env.uploadDir);

    // Original record is untouched, no second record or job created, AI not rerun.
    expect(await prisma.document.count({ where: { userId: user.id } })).toBe(1);
    expect(await prisma.processingJob.count({ where: { userId: user.id } })).toBe(1);
    const preserved = await prisma.document.findUniqueOrThrow({ where: { id: originalId } });
    expect(preserved.name).toBe('original.png');
    expect(classifyMock).not.toHaveBeenCalled();
    expect(extractMock).not.toHaveBeenCalled();
  });

  it('creates a new record when uploading a different image', async () => {
    const { token, user } = await registerAndLogin();
    const png = buildTinyPng();
    const jpg = buildTinyJpeg();

    const first = await uploadImage(token, png, 'a.png', 'image/png');
    expect(first.status).toBe(201);
    await waitForJob(first.body.uploaded[0].jobId);

    const second = await uploadImage(token, jpg, 'b.jpg', 'image/jpeg');
    expect(second.status).toBe(201);
    await waitForJob(second.body.uploaded[0].jobId);

    expect(second.body.uploaded[0].document.id).not.toBe(first.body.uploaded[0].document.id);
    expect(await prisma.document.count({ where: { userId: user.id } })).toBe(2);
  });

  it('allows different users to upload the same image independently (per-user isolation)', async () => {
    const owner = await registerAndLogin('img-owner@example.com', 'Owner');
    const other = await registerAndLogin('img-other@example.com', 'Other');
    const png = buildTinyPng();

    const first = await uploadImage(owner.token, png, 'shared.png', 'image/png');
    expect(first.status).toBe(201);
    await waitForJob(first.body.uploaded[0].jobId);

    const second = await uploadImage(other.token, png, 'shared.png', 'image/png');
    expect(second.status).toBe(201);
    await waitForJob(second.body.uploaded[0].jobId);

    expect(second.body.uploaded[0].document.id).not.toBe(first.body.uploaded[0].document.id);
    expect(await prisma.document.count()).toBe(2);
  });

  it('prevents duplicate records under concurrent uploads of the same image', async () => {
    const { token, user } = await registerAndLogin();
    const png = buildTinyPng();
    const userDir = path.resolve(env.uploadDir, user.id);

    const responses = await Promise.all(
      Array.from({ length: 5 }, (_, idx) => uploadImage(token, png, `race-${idx}.png`, 'image/png')),
    );

    const created = responses.filter((r) => r.status === 201);
    const duplicates = responses.filter((r) => r.status === 409);

    expect(created).toHaveLength(1);
    expect(duplicates).toHaveLength(4);

    const winnerId = created[0].body.uploaded[0].document.id;
    await waitForJob(created[0].body.uploaded[0].jobId);

    for (const dup of duplicates) {
      expect(dup.body.error.code).toBe('DUPLICATE_IMAGE');
      expect(dup.body.error.details.existingDocumentId).toBe(winnerId);
    }

    expect(await prisma.document.count({ where: { userId: user.id } })).toBe(1);
    expect(await prisma.processingJob.count({ where: { userId: user.id } })).toBe(1);

    const files = await fs.readdir(userDir);
    expect(files).toHaveLength(1);
  });

  it('handles mixed new + duplicate images in a single multi-file upload request', async () => {
    const { token, user } = await registerAndLogin();
    const png = buildTinyPng();
    const jpg = buildTinyJpeg();

    const first = await uploadImage(token, png, 'existing.png', 'image/png');
    expect(first.status).toBe(201);
    const existingId = first.body.uploaded[0].document.id;
    await waitForJob(first.body.uploaded[0].jobId);

    const mixed = await request(app)
      .post('/api/documents/upload')
      .set(auth(token))
      .attach('files', png, { filename: 'dup.png', contentType: 'image/png' })
      .attach('files', jpg, { filename: 'new.jpg', contentType: 'image/jpeg' });

    expect(mixed.status).toBe(201);
    expect(mixed.body.uploaded).toHaveLength(1);
    expect(mixed.body.uploaded[0].document.name).toBe('new.jpg');
    expect(mixed.body.rejected).toHaveLength(1);
    expect(mixed.body.rejected[0]).toMatchObject({
      name: 'dup.png',
      code: 'DUPLICATE_IMAGE',
      duplicate: true,
      existingDocumentId: existingId,
      existingDocumentName: 'existing.png',
    });
    await waitForJob(mixed.body.uploaded[0].jobId);
    expect(await prisma.document.count({ where: { userId: user.id } })).toBe(2);
  });

  it('keeps PDF document uploads working with imageSha256 set to null', async () => {
    const { token } = await registerAndLogin();
    const pdf = buildPdf('Certificate of Completion awarded to Jane Doe CERT-2026-42');
    const res = await request(app)
      .post('/api/documents/upload')
      .set(auth(token))
      .attach('files', pdf, { filename: 'cert.pdf', contentType: 'application/pdf' });
    expect(res.status).toBe(201);
    const { document, jobId } = res.body.uploaded[0];
    await waitForJob(jobId);

    const stored = await prisma.document.findUniqueOrThrow({ where: { id: document.id } });
    expect(stored.imageSha256).toBeNull();
    expect(stored.checksum).toMatch(/^[a-f0-9]{64}$/);
    expect(stored.status).toBe('completed');
  });
});

describe('Approval notifications and duplicate-approval guards', () => {
  it('dismisses pending review notifications on successful approval and persists dismissal in PostgreSQL', async () => {
    const { token, user } = await registerAndLogin();
    const lowConf = certExtraction({ certNumConf: 82, issuerConf: 84 });
    extractMock.mockResolvedValueOnce(lowConf).mockResolvedValueOnce(lowConf);

    const upload = await request(app)
      .post('/api/documents/upload')
      .set(auth(token))
      .attach('files', buildPdf('Certificate of Completion Jane Doe CERT-2026-42'), {
        filename: 'review-cert.pdf',
        contentType: 'application/pdf',
      });
    const { document, jobId } = upload.body.uploaded[0];
    await waitForJob(jobId);

    const beforeActive = await request(app).get('/api/activities?activeOnly=true').set(auth(token));
    expect(beforeActive.status).toBe(200);
    expect(beforeActive.body.some((a: { kind: string; documentId?: string }) => a.kind === 'review' && a.documentId === document.id)).toBe(true);

    const approve = await request(app)
      .post(`/api/documents/${document.id}/review`)
      .set(auth(token))
      .send({ decision: 'approved', comments: 'Verified against scan.' });
    expect(approve.status).toBe(200);
    expect(approve.body.finalized).toBe(true);
    expect(approve.body.workflowState).toBe('APPROVED');

    // Simulates page refresh fetching persisted notification state from PostgreSQL.
    const afterActive = await request(app).get('/api/activities?activeOnly=true').set(auth(token));
    expect(afterActive.status).toBe(200);
    expect(
      afterActive.body.some(
        (a: { kind: string; documentId?: string; dismissedAt: string | null }) =>
          a.kind === 'review' && a.documentId === document.id,
      ),
    ).toBe(false);

    const allActivities = await request(app).get('/api/activities').set(auth(token));
    const reviewNotifs = allActivities.body.filter(
      (a: { kind: string; documentId?: string }) => a.kind === 'review' && a.documentId === document.id,
    );
    expect(reviewNotifs.length).toBeGreaterThanOrEqual(1);
    expect(reviewNotifs.every((a: { dismissedAt: string | null; readAt: string | null }) => Boolean(a.dismissedAt && a.readAt))).toBe(true);

    const dbPendingNotifs = await prisma.activity.findMany({
      where: { userId: user.id, documentId: document.id, kind: 'review' },
    });
    expect(dbPendingNotifs.every((n) => n.dismissedAt !== null && n.readAt !== null)).toBe(true);
  });

  it('keeps pending review notifications visible when approval fails', async () => {
    const { token } = await registerAndLogin();
    const invalid = certExtraction({ certNum: null, issueDate: 'not-a-date' });
    extractMock.mockResolvedValueOnce(invalid).mockResolvedValueOnce(invalid);

    const upload = await request(app)
      .post('/api/documents/upload')
      .set(auth(token))
      .attach('files', buildPdf('Certificate Jane Doe'), {
        filename: 'invalid-cert.pdf',
        contentType: 'application/pdf',
      });
    const { document, jobId } = upload.body.uploaded[0];
    await waitForJob(jobId);

    // Triggering approval on a non-existent field fails cleanly with 404.
    const failedField = await request(app)
      .post(`/api/documents/${document.id}/review/fields/nonexistent_field/approve`)
      .set(auth(token))
      .send({ comments: '' });
    expect(failedField.status).toBe(404);

    // Attempting document-level approval on invalid/missing required data is blocked with 409,
    // writes zero bogus approval records, and keeps the pending review notification active.
    const failedDoc = await request(app)
      .post(`/api/documents/${document.id}/review`)
      .set(auth(token))
      .send({ decision: 'approved', comments: 'Attempt approve' });
    expect(failedDoc.status).toBe(409);
    expect(failedDoc.body.error.message).toContain('mandatory validation failed');

    const active = await request(app).get('/api/activities?activeOnly=true').set(auth(token));
    expect(
      active.body.some((a: { kind: string; documentId?: string }) => a.kind === 'review' && a.documentId === document.id),
    ).toBe(true);

    // Repeating document-level approval still returns 409 and creates ZERO approval records.
    const repeatDoc = await request(app)
      .post(`/api/documents/${document.id}/review`)
      .set(auth(token))
      .send({ decision: 'approved', comments: 'Repeat attempt' });
    expect(repeatDoc.status).toBe(409);

    const docApprovals = await prisma.reviewRecord.findMany({
      where: { documentId: document.id, fieldKey: null, decision: 'approved' },
    });
    expect(docApprovals).toHaveLength(0);
  });

  it('blocks repeated approval on a hard-error field and concurrent document approval', async () => {
    const { token } = await registerAndLogin();
    const invalid = certExtraction({ certNum: null });
    extractMock.mockResolvedValueOnce(invalid);

    const upload = await request(app)
      .post('/api/documents/upload')
      .set(auth(token))
      .attach('files', buildPdf('Certificate Jane Doe'), {
        filename: 'missing-cert-num.pdf',
        contentType: 'application/pdf',
      });
    const { document, jobId } = upload.body.uploaded[0];
    await waitForJob(jobId);

    const first = await request(app)
      .post(`/api/documents/${document.id}/review/fields/certificate_number/approve`)
      .set(auth(token))
      .send({ comments: 'First try' });
    expect(first.status).toBe(409);

    const second = await request(app)
      .post(`/api/documents/${document.id}/review/fields/certificate_number/approve`)
      .set(auth(token))
      .send({ comments: 'Second try' });
    expect(second.status).toBe(409);

    const fieldRecords = await prisma.reviewRecord.findMany({
      where: { documentId: document.id, fieldKey: 'certificate_number' },
    });
    expect(fieldRecords).toHaveLength(0);

    const fieldActivities = await prisma.activity.findMany({
      where: { documentId: document.id, title: 'Field approved' },
    });
    expect(fieldActivities).toHaveLength(0);

    // Concurrent document-level approvals on a valid pending-review document produce only one approval.
    const lowConf = certExtraction({ certNumConf: 82 });
    extractMock.mockResolvedValueOnce(lowConf).mockResolvedValueOnce(lowConf);
    const upload2 = await request(app)
      .post('/api/documents/upload')
      .set(auth(token))
      .attach('files', buildPdf('Certificate of Completion Two Jane Doe CERT-2026-42'), {
        filename: 'concurrent-approve.pdf',
        contentType: 'application/pdf',
      });
    const doc2Id = upload2.body.uploaded[0].document.id;
    await waitForJob(upload2.body.uploaded[0].jobId);

    const results = await Promise.all([
      request(app).post(`/api/documents/${doc2Id}/review`).set(auth(token)).send({ decision: 'approved', comments: 'A' }),
      request(app).post(`/api/documents/${doc2Id}/review`).set(auth(token)).send({ decision: 'approved', comments: 'B' }),
      request(app).post(`/api/documents/${doc2Id}/review`).set(auth(token)).send({ decision: 'approved', comments: 'C' }),
    ]);

    expect(results.filter((r) => r.status === 200)).toHaveLength(1);
    expect(results.filter((r) => r.status === 409)).toHaveLength(2);
    expect(await prisma.reviewRecord.count({ where: { documentId: doc2Id, fieldKey: null, decision: 'approved' } })).toBe(1);
    expect(await prisma.activity.count({ where: { documentId: doc2Id, title: 'Review approved' } })).toBe(1);
  });

  it('persists manual notification read/dismiss actions with user isolation', async () => {
    const owner = await registerAndLogin('notif-owner@example.com', 'Owner');
    const other = await registerAndLogin('notif-other@example.com', 'Other');

    const upload = await uploadImage(owner.token, buildTinyPng(), 'notif.png', 'image/png');
    await waitForJob(upload.body.uploaded[0].jobId);

    const activeBefore = await request(app).get('/api/activities?activeOnly=true').set(auth(owner.token));
    expect(activeBefore.body.length).toBeGreaterThanOrEqual(2);
    const targetId = activeBefore.body[0].id;

    // Another user cannot dismiss or mark read.
    expect((await request(app).patch(`/api/activities/${targetId}/dismiss`).set(auth(other.token))).status).toBe(404);
    expect((await request(app).patch(`/api/activities/${targetId}/read`).set(auth(other.token))).status).toBe(404);

    // Owner marks read then dismisses.
    const readRes = await request(app).patch(`/api/activities/${targetId}/read`).set(auth(owner.token));
    expect(readRes.status).toBe(200);
    expect(readRes.body.readAt).toBeTruthy();

    const dismissRes = await request(app).patch(`/api/activities/${targetId}/dismiss`).set(auth(owner.token));
    expect(dismissRes.status).toBe(200);
    expect(dismissRes.body.dismissedAt).toBeTruthy();

    const afterOne = await request(app).get('/api/activities?activeOnly=true').set(auth(owner.token));
    expect(afterOne.body.some((item: { id: string }) => item.id === targetId)).toBe(false);

    const clearAll = await request(app).post('/api/activities/dismiss-all').set(auth(owner.token));
    expect(clearAll.status).toBe(200);
    expect(clearAll.body.count).toBeGreaterThanOrEqual(1);

    const afterAll = await request(app).get('/api/activities?activeOnly=true').set(auth(owner.token));
    expect(afterAll.body).toHaveLength(0);
  });

  it('dismisses active notifications on document deletion without affecting unrelated documents or failing authorization', async () => {
    const owner = await registerAndLogin('del-owner@example.com', 'Owner');
    const other = await registerAndLogin('del-other@example.com', 'Other');

    const upA = await request(app)
      .post('/api/documents/upload')
      .set(auth(owner.token))
      .attach('files', buildPdf('Certificate A Jane Doe CERT-A'), {
        filename: 'doc-a.pdf',
        contentType: 'application/pdf',
      });
    const upB = await request(app)
      .post('/api/documents/upload')
      .set(auth(owner.token))
      .attach('files', buildPdf('Certificate B Jane Doe CERT-B'), {
        filename: 'doc-b.pdf',
        contentType: 'application/pdf',
      });
    const docAId = upA.body.uploaded[0].document.id;
    const docBId = upB.body.uploaded[0].document.id;
    await waitForJob(upA.body.uploaded[0].jobId);
    await waitForJob(upB.body.uploaded[0].jobId);

    // Another user cannot delete owner's document (failed delete keeps doc intact).
    const unauthorizedDel = await request(app).delete(`/api/documents/${docAId}`).set(auth(other.token));
    expect(unauthorizedDel.status).toBe(404);
    expect(await prisma.document.count({ where: { id: docAId } })).toBe(1);

    // Owner deletes docA.
    const delRes = await request(app).delete(`/api/documents/${docAId}`).set(auth(owner.token));
    expect(delRes.status).toBe(200);
    expect(delRes.body.deleted).toBe(true);

    // Refresh checks: docA is gone, docB untouched, active notifications for docA are dismissed.
    const docsAfter = await request(app).get('/api/documents/all').set(auth(owner.token));
    expect(docsAfter.body.map((d: { id: string }) => d.id)).toEqual([docBId]);

    const activeNotifs = await request(app).get('/api/activities?activeOnly=true').set(auth(owner.token));
    expect(activeNotifs.body.every((n: { documentName: string }) => n.documentName !== 'doc-a.pdf')).toBe(true);

    const audit = await prisma.auditLog.findFirst({
      where: { userId: owner.user.id, action: 'document.deleted' },
      orderBy: { createdAt: 'desc' },
    });
    expect(audit?.detail).toBe('Document "doc-a.pdf" was deleted.');
  });
});
