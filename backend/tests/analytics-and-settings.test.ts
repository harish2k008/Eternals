import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../src/config/prisma.js';
import { app, auth, registerAndLogin, resetDatabase } from './helpers.js';

beforeEach(async () => {
  await resetDatabase();
});

async function seedDocument(
  userId: string,
  fullName: string,
  input: {
    name: string;
    documentType: string;
    status: string;
    workflowState: string;
    verification: string;
    createdAt: Date;
    sizeBytes?: number;
  },
) {
  return prisma.document.create({
    data: {
      userId,
      name: input.name,
      mimeType: 'application/pdf',
      extension: 'pdf',
      sizeBytes: input.sizeBytes ?? 2048,
      checksum: `chk-${input.name}-${Math.random().toString(36).slice(2)}`,
      storagePath: `${userId}/${input.name}`,
      documentType: input.documentType,
      status: input.status,
      workflowState: input.workflowState,
      verification: input.verification,
      uploadedBy: fullName,
      createdAt: input.createdAt,
    },
  });
}

describe('Analytics API (database-backed, filtered, no duplicates)', () => {
  it('computes exclusive status metrics, review trends, processing trends, and filters accurately', async () => {
    const { token, user } = await registerAndLogin('analytics@example.com', 'Analyst One');
    const intruder = await registerAndLogin('other-analytics@example.com', 'Other User');

    const now = new Date();
    const daysAgo = (n: number) => new Date(now.getTime() - n * 86_400_000);

    const invVerified = await seedDocument(user.id, user.fullName, {
      name: 'inv-ok.pdf',
      documentType: 'Invoice',
      status: 'completed',
      workflowState: 'APPROVED',
      verification: 'passed',
      createdAt: daysAgo(1),
    });
    const invPending = await seedDocument(user.id, user.fullName, {
      name: 'inv-pending.pdf',
      documentType: 'Invoice',
      status: 'requires_review',
      workflowState: 'PENDING_REVIEW',
      verification: 'flagged',
      createdAt: daysAgo(2),
    });
    const certRejected = await seedDocument(user.id, user.fullName, {
      name: 'cert-rej.pdf',
      documentType: 'Certificate',
      status: 'failed',
      workflowState: 'REJECTED',
      verification: 'failed',
      createdAt: daysAgo(3),
    });
    const receiptFailed = await seedDocument(user.id, user.fullName, {
      name: 'rcpt-fail.pdf',
      documentType: 'Receipt',
      status: 'failed',
      workflowState: 'VERIFICATION_FAILED',
      verification: 'failed',
      createdAt: daysAgo(45),
    });
    await seedDocument(user.id, user.fullName, {
      name: 'form-proc.pdf',
      documentType: 'Form',
      status: 'processing',
      workflowState: 'PROCESSING',
      verification: 'pending',
      createdAt: daysAgo(0),
    });

    // Review decisions (document-level fieldKey: null)
    await prisma.reviewRecord.createMany({
      data: [
        {
          documentId: invVerified.id,
          reviewerId: user.id,
          fieldKey: null,
          decision: 'approved',
          comments: 'Looks good',
          createdAt: daysAgo(1),
        },
        {
          documentId: certRejected.id,
          reviewerId: user.id,
          fieldKey: null,
          decision: 'rejected',
          comments: 'Invalid stamp',
          createdAt: daysAgo(3),
        },
      ],
    });

    // Processing jobs: 2 completed, 2 failed attempts (e.g. one retried doc + one failed doc)
    await prisma.processingJob.createMany({
      data: [
        {
          documentId: invVerified.id,
          userId: user.id,
          status: 'completed',
          durationMs: 2400,
          createdAt: daysAgo(1),
        },
        {
          documentId: invPending.id,
          userId: user.id,
          status: 'completed',
          durationMs: 3600,
          createdAt: daysAgo(2),
        },
        {
          documentId: receiptFailed.id,
          userId: user.id,
          status: 'failed',
          error: 'Parse error',
          createdAt: daysAgo(45),
        },
        {
          documentId: receiptFailed.id,
          userId: user.id,
          status: 'failed',
          error: 'Retry parse error',
          createdAt: daysAgo(45),
        },
      ],
    });

    // Unfiltered overview
    const ov = await request(app).get('/api/analytics/overview').set(auth(token));
    expect(ov.status).toBe(200);
    expect(ov.body.summary).toMatchObject({
      total: 5,
      verified: 1,
      pendingReview: 1,
      rejected: 1,
      failed: 1,
      failedProcessingAttempts: 2,
      processing: 1,
      successRate: 25, // 1 verified / (5 - 1 processing) = 25%
      acceptedReviews: 1,
      rejectedReviews: 1,
    });
    const statusSum = ov.body.statusDistribution.reduce(
      (sum: number, item: { value: number }) => sum + item.value,
      0,
    );
    expect(statusSum).toBe(5);
    const typeSum = ov.body.typeDistribution.reduce(
      (sum: number, item: { value: number }) => sum + item.value,
      0,
    );
    expect(typeSum).toBe(5);

    // Filter by type=Invoice
    const invOnly = await request(app).get('/api/analytics/overview?type=Invoice').set(auth(token));
    expect(invOnly.status).toBe(200);
    expect(invOnly.body.summary).toMatchObject({
      total: 2,
      verified: 1,
      pendingReview: 1,
      rejected: 0,
      failed: 0,
    });

    // Filter by status=rejected
    const rejectedOnly = await request(app)
      .get('/api/analytics/overview?status=rejected')
      .set(auth(token));
    expect(rejectedOnly.status).toBe(200);
    expect(rejectedOnly.body.summary.total).toBe(1);
    expect(rejectedOnly.body.summary.rejected).toBe(1);

    // Filter by range=7d excludes the 45-day-old receipt
    const last7d = await request(app).get('/api/analytics/overview?range=7d').set(auth(token));
    expect(last7d.status).toBe(200);
    expect(last7d.body.summary.total).toBe(4);
    expect(last7d.body.summary.failed).toBe(0);

    // Trends include uploadsOverTime, reviewTrends, and processingTrends
    const tr = await request(app).get('/api/analytics/trends?range=7d').set(auth(token));
    expect(tr.status).toBe(200);
    expect(tr.body.uploadsOverTime).toHaveLength(7);
    expect(
      tr.body.uploadsOverTime.reduce((s: number, p: { uploaded: number }) => s + p.uploaded, 0),
    ).toBe(4);
    expect(
      tr.body.reviewTrends.reduce((s: number, p: { accepted: number }) => s + p.accepted, 0),
    ).toBe(1);
    expect(
      tr.body.reviewTrends.reduce((s: number, p: { rejected: number }) => s + p.rejected, 0),
    ).toBe(1);
    expect(
      tr.body.processingTrends.reduce((s: number, p: { succeeded: number }) => s + p.succeeded, 0),
    ).toBe(2);

    // Invalid query param rejected cleanly
    const bad = await request(app)
      .get('/api/analytics/overview?range=invalid')
      .set(auth(token));
    expect(bad.status).toBe(400);

    // Updates reflect immediately when document status changes
    await prisma.document.update({
      where: { id: invPending.id },
      data: { status: 'completed', workflowState: 'APPROVED', verification: 'passed' },
    });
    const refreshed = await request(app).get('/api/analytics/overview').set(auth(token));
    expect(refreshed.body.summary.verified).toBe(2);
    expect(refreshed.body.summary.pendingReview).toBe(0);

    // Tenant isolation
    const intruderOv = await request(app).get('/api/analytics/overview').set(auth(intruder.token));
    expect(intruderOv.body.summary.total).toBe(0);
  });
});

describe('Settings security summary & persistence', () => {
  it('persists general, document, verification, and notification settings and exposes non-secret security summary', async () => {
    const { token, user } = await registerAndLogin('settings@example.com', 'Settings User');

    const patch = await request(app)
      .patch('/api/settings')
      .set(auth(token))
      .send({
        profile: {
          fullName: 'Updated Name',
          department: 'Finance Ops',
          timezone: 'Asia/Kolkata',
          language: 'English (India)',
        },
        documents: {
          maxFileSizeMb: 5,
          dateFormat: 'DD/MM/YYYY',
          enabledTypes: { Receipt: false },
        },
        processing: {
          confidenceThreshold: 88,
          duplicateSensitivity: 'high',
          autoClassify: true,
          targetedRetry: false,
          sensitivityPolicy: { low: 'auto_if_valid', medium: 'human_review', high: 'human_review' },
        },
        notifications: {
          events: { processingComplete: true, duplicateDetected: false },
        },
      });
    expect(patch.status).toBe(200);
    expect(patch.body.profile.department).toBe('Finance Ops');
    expect(patch.body.profile.timezone).toBe('Asia/Kolkata');
    expect(patch.body.documents.dateFormat).toBe('DD/MM/YYYY');
    expect(patch.body.documents.enabledTypes.Receipt).toBe(false);
    expect(patch.body.processing.confidenceThreshold).toBe(88);
    expect(patch.body.processing.sensitivityPolicy.medium).toBe('human_review');
    expect(patch.body.notifications.events.processingComplete).toBe(true);
    expect(patch.body.notifications.events.duplicateDetected).toBe(false);

    // /api/auth/me includes updated name + createdAt
    const me = await request(app).get('/api/auth/me').set(auth(token));
    expect(me.status).toBe(200);
    expect(me.body.user.fullName).toBe('Updated Name');
    expect(me.body.user.createdAt).toBeTruthy();

    await seedDocument(user.id, 'Updated Name', {
      name: 'stored.pdf',
      documentType: 'Invoice',
      status: 'completed',
      workflowState: 'APPROVED',
      verification: 'passed',
      createdAt: new Date(),
      sizeBytes: 4096,
    });

    // Security summary returns real metadata and zero secrets
    const summary = await request(app).get('/api/settings/security-summary').set(auth(token));
    expect(summary.status).toBe(200);
    expect(summary.body.supportedFormats).toContain('PDF');
    expect(summary.body.serverMaxUploadMb).toBeGreaterThan(0);
    expect(summary.body.storage).toMatchObject({ documentCount: 1, totalBytes: 4096 });
    expect(summary.body.account.email).toBe('settings@example.com');
    const serialized = JSON.stringify(summary.body);
    expect(serialized).not.toContain('passwordHash');
    expect(serialized).not.toContain('JWT_SECRET');
    expect(serialized).not.toContain('GEMINI_API_KEY');
    expect(serialized).not.toContain('DATABASE_URL');
    expect(serialized).not.toContain('test-gemini-key');
  });
});
