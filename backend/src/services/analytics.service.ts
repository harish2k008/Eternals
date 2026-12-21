import { prisma } from '../config/prisma.js';

const TYPE_COLORS: Record<string, string> = {
  Invoice: '#1f2937',
  Receipt: '#0891b2',
  Certificate: '#3b82f6',
  'Identity Document': '#6366f1',
  Contract: '#7c3aed',
  'Purchase Order': '#0284c7',
  'Bank Statement': '#0f766e',
  'Resume / CV': '#db2777',
  Form: '#f59e0b',
  Report: '#22c55e',
  Other: '#cbd5e1',
};
const TYPE_ORDER = [
  'Invoice',
  'Receipt',
  'Certificate',
  'Identity Document',
  'Contract',
  'Purchase Order',
  'Bank Statement',
  'Resume / CV',
  'Form',
  'Report',
  'Other',
];

function dayKey(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function monthKey(date: Date): string {
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
}

function lastNDays(n: number, now = new Date()): Date[] {
  const days: Date[] = [];
  for (let i = n - 1; i >= 0; i -= 1) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    d.setUTCDate(d.getUTCDate() - i);
    days.push(d);
  }
  return days;
}

function lastNMonths(n: number, now = new Date()): Date[] {
  const months: Date[] = [];
  for (let i = n - 1; i >= 0; i -= 1) {
    months.push(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1)));
  }
  return months;
}

function classifyStatus(status: string): 'successful' | 'flagged' | 'failed' | 'other' {
  if (status === 'completed') return 'successful';
  if (status === 'requires_review') return 'flagged';
  if (status === 'failed') return 'failed';
  return 'other';
}

export async function getAnalyticsOverview(userId: string) {
  const [documents, jobs, duplicateLogs, exports] = await Promise.all([
    prisma.document.findMany({
      where: { userId },
      select: { id: true, status: true, verification: true, documentType: true, createdAt: true },
    }),
    prisma.processingJob.findMany({
      where: { userId, status: 'completed', durationMs: { not: null } },
      select: { durationMs: true, document: { select: { documentType: true } } },
    }),
    prisma.auditLog.findMany({
      where: { userId, action: 'duplicate.detected' },
      orderBy: { createdAt: 'desc' },
      select: { metadata: true, document: { select: { name: true, vendor: true, documentNumber: true } } },
    }),
    prisma.auditLog.count({ where: { userId, action: { in: ['extraction.exported', 'comparison.exported'] } } }),
  ]);

  const total = documents.length;
  const verified = documents.filter((doc) => doc.status === 'completed').length;
  const pendingReview = documents.filter((doc) => doc.status === 'requires_review').length;
  const failed = documents.filter((doc) => doc.status === 'failed').length;
  const processing = total - verified - pendingReview - failed;
  const completed = total - processing;
  const successRate = completed > 0 ? (verified / completed) * 100 : 0;

  const typeDistribution = TYPE_ORDER.map((type) => ({
    name: type,
    value: documents.filter((doc) => doc.documentType === type).length,
    color: TYPE_COLORS[type],
  })).filter((item) => item.value > 0);

  const durations = jobs
    .map((job) => job.durationMs ?? 0)
    .filter((value) => value > 0)
    .sort((a, b) => a - b);
  const avgDurationMs = durations.length
    ? Math.round(durations.reduce((sum, value) => sum + value, 0) / durations.length)
    : 0;
  const medianDurationMs = durations.length
    ? Math.round(durations[Math.floor(durations.length / 2)])
    : 0;

  const duplicates = duplicateLogs.map((log) => {
    const meta = (log.metadata ?? {}) as { similarity?: number; verdict?: string; otherDocumentName?: string };
    return {
      similarity: meta.similarity ?? 0,
      verdict: meta.verdict ?? 'near',
      otherDocumentName: meta.otherDocumentName ?? 'another document',
      document: log.document,
    };
  });
  const exact = duplicates.filter((item) => item.verdict === 'exact').length;
  const near = duplicates.filter((item) => item.verdict !== 'exact').length;

  return {
    summary: {
      total,
      verified,
      pendingReview,
      failed,
      processing,
      successRate: Math.round(successRate * 10) / 10,
    },
    typeDistribution,
    duplicates: {
      exact,
      near,
      rate: total > 0 ? Math.round(((exact + near) / total) * 1000) / 10 : 0,
      prevented: exact,
      clusters: duplicates.slice(0, 6).map((item) => ({
        name: `${item.document?.vendor ?? 'Workspace'} · ${item.document?.documentNumber ?? item.document?.name ?? 'Document'}`,
        match: `${item.document?.name ?? 'Document'} ↔ ${item.otherDocumentName}`,
        similarity: item.similarity,
        verdict:
          item.verdict === 'exact'
            ? 'Exact duplicate · flagged for confirmation'
            : `Near duplicate · ${item.similarity}% similarity`,
        tone: item.verdict === 'exact' ? 'red' : 'amber',
      })),
    },
    processing: {
      avgDurationMs,
      medianDurationMs,
      completedRuns: jobs.length,
      exportsGenerated: exports,
    },
  };
}

export async function getAnalyticsTrends(userId: string, now = new Date()) {
  const [documents, jobs] = await Promise.all([
    prisma.document.findMany({
      where: { userId },
      select: { status: true, documentType: true, createdAt: true },
    }),
    prisma.processingJob.findMany({
      where: { userId, status: 'completed', durationMs: { not: null } },
      select: { durationMs: true, document: { select: { documentType: true } } },
    }),
  ]);

  const weekdayFormat = new Intl.DateTimeFormat('en-US', { weekday: 'short', timeZone: 'UTC' });
  const monthFormat = new Intl.DateTimeFormat('en-US', { month: 'short', timeZone: 'UTC' });

  const daily = lastNDays(7, now).map((day) => {
    const key = dayKey(day);
    const docs = documents.filter((doc) => dayKey(doc.createdAt) === key);
    const bucket = { successful: 0, flagged: 0, failed: 0 };
    for (const doc of docs) {
      const kind = classifyStatus(doc.status);
      if (kind === 'successful') bucket.successful += 1;
      if (kind === 'flagged') bucket.flagged += 1;
      if (kind === 'failed') bucket.failed += 1;
    }
    return {
      day: weekdayFormat.format(day),
      documents: docs.length,
      ...bucket,
    };
  });

  const monthly = lastNMonths(6, now).map((month) => {
    const key = monthKey(month);
    const docs = documents.filter((doc) => monthKey(doc.createdAt) === key);
    const completedRuns = docs.filter((doc) => ['completed', 'requires_review', 'failed'].includes(doc.status));
    const verifiedCount = docs.filter((doc) => doc.status === 'completed').length;
    const failureCount = docs.filter((doc) => doc.status === 'requires_review').length;
    const failedCount = docs.filter((doc) => doc.status === 'failed').length;
    return {
      month: monthFormat.format(month),
      processed: docs.length,
      successRate: completedRuns.length > 0 ? Math.round((verifiedCount / completedRuns.length) * 1000) / 10 : 0,
      failed: failedCount,
      flagged: failureCount,
    };
  });

  const durationByType = TYPE_ORDER.map((type) => {
    const runs = jobs.filter((job) => job.document.documentType === type && (job.durationMs ?? 0) > 0);
    const avg = runs.length
      ? runs.reduce((sum, job) => sum + (job.durationMs ?? 0), 0) / runs.length / 1000
      : 0;
    return { type, seconds: Math.round(avg * 10) / 10 };
  });

  return {
    daily,
    monthly: monthly.map(({ month, processed, successRate }) => ({ month, processed, successRate })),
    failureTrends: monthly.map(({ month, failed, flagged }) => ({ month, failed, flagged })),
    durationByType,
    weeklyProcessedTotal: daily.reduce((sum, item) => sum + item.documents, 0),
    weeklyVerifiedTotal: daily.reduce((sum, item) => sum + item.successful, 0),
  };
}
