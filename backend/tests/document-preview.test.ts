import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { env } from '../src/config/env.js';
import { prisma } from '../src/config/prisma.js';
import { app, auth, buildPdf, buildTinyPng, registerAndLogin, resetDatabase } from './helpers.js';

beforeEach(async () => {
  await resetDatabase();
});

async function seedStoredDocument(
  userId: string,
  fullName: string,
  input: { name: string; mimeType: string; extension: string; content: Buffer },
) {
  const docId = crypto.randomUUID();
  const relPath = `${userId}/${docId}.${input.extension}`;
  const absPath = path.resolve(env.uploadDir, relPath);
  await fs.mkdir(path.dirname(absPath), { recursive: true });
  await fs.writeFile(absPath, input.content);

  const checksum = crypto.createHash('sha256').update(input.content).digest('hex');
  const doc = await prisma.document.create({
    data: {
      id: docId,
      userId,
      name: input.name,
      mimeType: input.mimeType,
      extension: input.extension,
      sizeBytes: input.content.length,
      checksum,
      storagePath: relPath,
      documentType: 'Invoice',
      status: 'completed',
      workflowState: 'APPROVED',
      verification: 'passed',
      uploadedBy: fullName,
    },
  });
  return { doc, absPath };
}

describe('Document preview streaming endpoint (GET /api/documents/:id/preview)', () => {
  it('streams inline PDF with ETag/304 caching, Range/206 support, and no download audit write', async () => {
    const { token, user } = await registerAndLogin('preview@example.com', 'Preview User');
    const pdfBuf = buildPdf('Multi-page invoice preview test content '.repeat(400));
    const { doc, absPath } = await seedStoredDocument(user.id, user.fullName, {
      name: 'large-invoice.pdf',
      mimeType: 'application/pdf',
      extension: 'pdf',
      content: pdfBuf,
    });

    try {
      // 1. Full inline preview
      const first = await request(app)
        .get(`/api/documents/${doc.id}/preview`)
        .set(auth(token))
        .buffer(true)
        .parse((res, cb) => {
          const chunks: Buffer[] = [];
          res.on('data', (chunk) => chunks.push(chunk));
          res.on('end', () => cb(null, Buffer.concat(chunks)));
        });

      expect(first.status).toBe(200);
      expect(first.headers['content-type']).toContain('application/pdf');
      expect(first.headers['content-disposition']).toContain('inline;');
      expect(first.headers['accept-ranges']).toBe('bytes');
      expect(first.headers['x-content-type-options']).toBe('nosniff');
      expect(first.headers.etag).toBeTruthy();
      expect(first.headers['cache-control']).toContain('private');
      expect((first.body as Buffer).equals(pdfBuf)).toBe(true);

      // Preview must NOT pollute download audit logs
      expect(
        await prisma.auditLog.count({ where: { documentId: doc.id, action: 'document.downloaded' } }),
      ).toBe(0);

      // 2. Repeated preview with If-None-Match returns instant 304
      const cached = await request(app)
        .get(`/api/documents/${doc.id}/preview`)
        .set(auth(token))
        .set('If-None-Match', first.headers.etag);
      expect(cached.status).toBe(304);

      // 3. HTTP Range request returns exact 206 byte slice
      const partial = await request(app)
        .get(`/api/documents/${doc.id}/preview`)
        .set(auth(token))
        .set('Range', 'bytes=0-63')
        .buffer(true)
        .parse((res, cb) => {
          const chunks: Buffer[] = [];
          res.on('data', (chunk) => chunks.push(chunk));
          res.on('end', () => cb(null, Buffer.concat(chunks)));
        });
      expect(partial.status).toBe(206);
      expect(partial.headers['content-range']).toBe(`bytes 0-63/${pdfBuf.length}`);
      expect(partial.headers['content-length']).toBe('64');
      expect((partial.body as Buffer).equals(pdfBuf.subarray(0, 64))).toBe(true);

      // 4. Invalid range returns 416
      const invalidRange = await request(app)
        .get(`/api/documents/${doc.id}/preview`)
        .set(auth(token))
        .set('Range', `bytes=${pdfBuf.length + 10}-${pdfBuf.length + 50}`);
      expect(invalidRange.status).toBe(416);

      // 5. Existing /download endpoint still serves attachment and logs audit entry
      const dl = await request(app).get(`/api/documents/${doc.id}/download`).set(auth(token));
      expect(dl.status).toBe(200);
      expect(dl.headers['content-disposition']).toContain('attachment');
      expect(
        await prisma.auditLog.count({ where: { documentId: doc.id, action: 'document.downloaded' } }),
      ).toBe(1);
    } finally {
      await fs.unlink(absPath).catch(() => undefined);
    }
  });

  it('serves PNG images inline and handles rapid switching across documents', async () => {
    const { token, user } = await registerAndLogin('preview-img@example.com', 'Image Reviewer');
    const pngBuf = buildTinyPng();
    const pdfBuf = buildPdf('Second document for switching test');

    const img = await seedStoredDocument(user.id, user.fullName, {
      name: 'receipt.png',
      mimeType: 'image/png',
      extension: 'png',
      content: pngBuf,
    });
    const pdf = await seedStoredDocument(user.id, user.fullName, {
      name: 'second.pdf',
      mimeType: 'application/pdf',
      extension: 'pdf',
      content: pdfBuf,
    });

    try {
      const [r1, r2, r3] = await Promise.all([
        request(app).get(`/api/documents/${img.doc.id}/preview`).set(auth(token)),
        request(app).get(`/api/documents/${pdf.doc.id}/preview`).set(auth(token)),
        request(app).get(`/api/documents/${img.doc.id}/preview`).set(auth(token)),
      ]);
      expect(r1.status).toBe(200);
      expect(r1.headers['content-type']).toContain('image/png');
      expect(r2.status).toBe(200);
      expect(r2.headers['content-type']).toContain('application/pdf');
      expect(r3.status).toBe(200);
      expect(r3.headers['content-type']).toContain('image/png');
    } finally {
      await fs.unlink(img.absPath).catch(() => undefined);
      await fs.unlink(pdf.absPath).catch(() => undefined);
    }
  });

  it('returns clear 401/404 errors for unauthorized, unknown, or missing-on-disk files', async () => {
    const owner = await registerAndLogin('owner-prev@example.com', 'Owner');
    const other = await registerAndLogin('other-prev@example.com', 'Other');

    const missingFileDoc = await prisma.document.create({
      data: {
        userId: owner.user.id,
        name: 'gone.pdf',
        mimeType: 'application/pdf',
        extension: 'pdf',
        sizeBytes: 123,
        checksum: 'missing-checksum',
        storagePath: `${owner.user.id}/does-not-exist.pdf`,
        documentType: 'Invoice',
        status: 'completed',
        workflowState: 'APPROVED',
        verification: 'passed',
        uploadedBy: owner.user.fullName,
      },
    });

    // Unauthenticated -> 401
    expect((await request(app).get(`/api/documents/${missingFileDoc.id}/preview`)).status).toBe(401);

    // Cross-user access -> 404
    expect(
      (await request(app).get(`/api/documents/${missingFileDoc.id}/preview`).set(auth(other.token))).status,
    ).toBe(404);

    // Missing file on disk -> 404 with clear message
    const missingRes = await request(app)
      .get(`/api/documents/${missingFileDoc.id}/preview`)
      .set(auth(owner.token));
    expect(missingRes.status).toBe(404);
    expect(missingRes.body.error.message).toContain('missing on disk');

    // Nonexistent UUID -> 404
    expect(
      (await request(app).get(`/api/documents/${crypto.randomUUID()}/preview`).set(auth(owner.token))).status,
    ).toBe(404);
  });
});
