import { Prisma } from '@prisma/client';
import { prisma } from '../config/prisma.js';
import { maskDocumentNumber } from '../utils/masking.js';

export interface AnalyticsFilter {
  range?: '7d' | '30d' | '90d' | '6m' | 'all';
  from?: string;
  to?: string;
  type?: string;
  status?: 'all' | 'verified' | 'pending_review' | 'rejected' | 'failed' | 'processing';
}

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
  Other: '#94a3b8',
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

type CanonicalStatus = 'verified' | 'pending_review' | 'rejected' | 'failed' | 'processing';

function canonicalStatus(doc: { status: string; workflowState: string }): CanonicalStatus {
  if (doc.workflowState === 'REJECTED') return 'rejected';
  if (doc.status === 'completed' || doc.workflowState === 'APPROVED') return 'verified';
  if (doc.status === 'failed') return 'failed';
  if (doc.status === 'requires_review') return 'pending_review';
  return 'processing';
}

function dayKey(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function monthKey(date: Date): string {
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
}

function parseIsoBoundary(value: string | undefined, endOfDay: boolean): Date | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  const dateOnly = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (dateOnly) {
    const year = Number(dateOnly[1]);
    const month = Number(dateOnly[2]);
    const day = Number(dateOnly[3]);
    const d = endOfDay
      ? new Date(Date.UTC(year, month - 1, day, 23, 59, 59, 999))
      : new Date(Date.UTC(year, month - 1, day, 0, 0, 0, 0));
    return Number.isNaN(d.getTime()) ? null : d;
  }
  const parsed = new Date(trimmed);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function resolveDateRange(filter: AnalyticsFilter, now = new Date()): { start: Date | null; end: Date } {
  const explicitFrom = parseIsoBoundary(filter.from, false);
  const explicitTo = parseIsoBoundary(filter.to, true);
  if (explicitFrom || explicitTo) {
    return {
      start: explicitFrom,
      end: explicitTo ?? new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 23, 59, 59, 999)),
    };
  }
  const range = filter.range ?? 'all';
  if (range === 'all') return { start: null, end: now };
  const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 23, 59, 59, 999));
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 0, 0, 0, 0));
  if (range === '7d') {
    start.setUTCDate(start.getUTCDate() - 6);
  } else if (range === '30d') {
    start.setUTCDate(start.getUTCDate() - 29);
  } else if (range === '90d') {
    start.setUTCDate(start.getUTCDate() - 89);
  } else if (range === '6m') {
    start.setUTCMonth(start.getUTCMonth() - 5, 1);
  }
  return { start, end };
}

function buildDocumentWhere(userId: string, filter: AnalyticsFilter, now = new Date()): Prisma.DocumentWhereInput {
  const { start, end } = resolveDateRange(filter, now);
  const where: Prisma.DocumentWhereInput = { userId };

  if (start || filter.to) {
    where.createdAt = {
      ...(start ? { gte: start } : {}),
      ...(filter.to ? { lte: end } : {}),
    };
  }
  if (filter.type) {
    where.documentType = filter.type;
  }
  if (filter.status && filter.status !== 'all') {
    switch (filter.status) {
      case 'verified':
        where.OR = [{ status: 'completed' }, { workflowState: 'APPROVED' }];
        where.workflowState = { not: 'REJECTED' };
        break;
      case 'rejected':
        where.workflowState = 'REJECTED';
        break;
      case 'failed':
        where.status = 'failed';
        where.workflowState = { not: 'REJECTED' };
        break;
      case 'pending_review':
        where.status = 'requires_review';
        where.workflowState = { notIn: ['REJECTED', 'APPROVED'] };
        break;
      case 'processing':
        where.status = { in: ['uploaded', 'queued', 'processing', 'extracting', 'validating'] };
        where.workflowState = { notIn: ['REJECTED', 'APPROVED'] };
        break;
    }
  }
  return where;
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

interface TimeBucket {
  key: string;
  label: string;
  start: Date;
  end: Date;
}

function buildTimeBuckets(filter: AnalyticsFilter, now = new Date()): TimeBucket[] {
  const shortDayFmt = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
  const monthFmt = new Intl.DateTimeFormat('en-US', { month: 'short', year: '2-digit', timeZone: 'UTC' });
  const { start, end } = resolveDateRange(filter, now);

  if (filter.range === '7d') {
    return lastNDays(7, now).map((d) => ({
      key: dayKey(d),
      label: shortDayFmt.format(d),
      start: d,
      end: new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 23, 59, 59, 999)),
    }));
  }

  if (filter.range === '30d') {
    return lastNDays(30, now).map((d) => ({
      key: dayKey(d),
      label: shortDayFmt.format(d),
      start: d,
      end: new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 23, 59, 59, 999)),
    }));
  }

  if (filter.range === '90d') {
    const buckets: TimeBucket[] = [];
    const anchor = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    anchor.setUTCDate(anchor.getUTCDate() - 84);
    for (let i = 0; i < 13; i += 1) {
      const bStart = new Date(anchor.getTime() + i * 7 * 86_400_000);
      const bEnd = new Date(bStart.getTime() + 6 * 86_400_000 + 86_399_999);
      buckets.push({
        key: dayKey(bStart),
        label: shortDayFmt.format(bStart),
        start: bStart,
        end: bEnd,
      });
    }
    return buckets;
  }

  // Custom date range
  if (start && (filter.from || filter.to)) {
    const spanDays = Math.max(1, Math.ceil((end.getTime() - start.getTime()) / 86_400_000));
    if (spanDays <= 31) {
      const buckets: TimeBucket[] = [];
      const cur = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), start.getUTCDate()));
      while (cur.getTime() <= end.getTime() && buckets.length < 32) {
        buckets.push({
          key: dayKey(cur),
          label: shortDayFmt.format(cur),
          start: new Date(cur.getTime()),
          end: new Date(Date.UTC(cur.getUTCFullYear(), cur.getUTCMonth(), cur.getUTCDate(), 23, 59, 59, 999)),
        });
        cur.setUTCDate(cur.getUTCDate() + 1);
      }
      return buckets;
    }
    if (spanDays <= 120) {
      const buckets: TimeBucket[] = [];
      const cur = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), start.getUTCDate()));
      while (cur.getTime() <= end.getTime() && buckets.length < 18) {
        const bStart = new Date(cur.getTime());
        const bEnd = new Date(bStart.getTime() + 6 * 86_400_000 + 86_399_999);
        buckets.push({ key: dayKey(bStart), label: shortDayFmt.format(bStart), start: bStart, end: bEnd });
        cur.setUTCDate(cur.getUTCDate() + 7);
      }
      return buckets;
    }
  }

  // Default: last 6 monthly buckets
  return lastNMonths(6, now).map((m) => {
    const mEnd = new Date(Date.UTC(m.getUTCFullYear(), m.getUTCMonth() + 1, 0, 23, 59, 59, 999));
    return {
      key: monthKey(m),
      label: monthFmt.format(m),
      start: m,
      end: mEnd,
    };
  });
}

export async function getAnalyticsOverview(userId: string, filter: AnalyticsFilter = {}, now = new Date()) {
  const docWhere = buildDocumentWhere(userId, filter, now);
  const { start, end } = resolveDateRange(filter, now);
  const dateFilter = start || filter.to
    ? {
        ...(start ? { gte: start } : {}),
        ...(filter.to ? { lte: end } : {}),
      }
    : undefined;

  const jobDocRelationWhere: Prisma.DocumentWhereInput = {
    userId,
    ...(filter.type ? { documentType: filter.type } : {}),
    ...(docWhere.status ? { status: docWhere.status } : {}),
    ...(docWhere.workflowState ? { workflowState: docWhere.workflowState } : {}),
    ...(docWhere.OR ? { OR: docWhere.OR } : {}),
  };

  const [documents, completedJobs, failedJobsCount, duplicateLogs, exports, reviewDecisionCounts] =
    await Promise.all([
      prisma.document.findMany({
        where: docWhere,
        select: {
          id: true,
          status: true,
          workflowState: true,
          verification: true,
          documentType: true,
          createdAt: true,
        },
      }),
      prisma.processingJob.findMany({
        where: {
          userId,
          status: 'completed',
          durationMs: { not: null },
          ...(dateFilter ? { createdAt: dateFilter } : {}),
          ...(filter.type || (filter.status && filter.status !== 'all')
            ? { document: jobDocRelationWhere }
            : {}),
        },
        select: { durationMs: true, document: { select: { documentType: true } } },
      }),
      prisma.processingJob.count({
        where: {
          userId,
          status: 'failed',
          ...(dateFilter ? { createdAt: dateFilter } : {}),
          ...(filter.type || (filter.status && filter.status !== 'all')
            ? { document: jobDocRelationWhere }
            : {}),
        },
      }),
      prisma.auditLog.findMany({
        where: {
          userId,
          action: 'duplicate.detected',
          ...(dateFilter ? { createdAt: dateFilter } : {}),
        },
        orderBy: { createdAt: 'desc' },
        select: {
          metadata: true,
          document: { select: { name: true, vendor: true, documentNumber: true, documentType: true } },
        },
      }),
      prisma.auditLog.count({
        where: {
          userId,
          action: { in: ['extraction.exported', 'comparison.exported'] },
          ...(dateFilter ? { createdAt: dateFilter } : {}),
        },
      }),
      prisma.reviewRecord.groupBy({
        by: ['decision'],
        where: {
          fieldKey: null,
          document: docWhere,
        },
        _count: { _all: true },
      }),
    ]);

  let verified = 0;
  let pendingReview = 0;
  let rejected = 0;
  let failed = 0;
  let processing = 0;

  const typeCounts = new Map<string, number>();
  for (const doc of documents) {
    const state = canonicalStatus(doc);
    if (state === 'verified') verified += 1;
    else if (state === 'pending_review') pendingReview += 1;
    else if (state === 'rejected') rejected += 1;
    else if (state === 'failed') failed += 1;
    else processing += 1;

    typeCounts.set(doc.documentType, (typeCounts.get(doc.documentType) ?? 0) + 1);
  }

  const total = documents.length;
  const completed = total - processing;
  const successRate = completed > 0 ? (verified / completed) * 100 : 0;

  const typeDistribution = TYPE_ORDER.map((type) => ({
    name: type,
    value: typeCounts.get(type) ?? 0,
    color: TYPE_COLORS[type],
  })).filter((item) => item.value > 0);

  const statusDistribution = [
    { key: 'verified', name: 'Verified', value: verified, color: '#10b981' },
    { key: 'pending_review', name: 'Awaiting Review', value: pendingReview, color: '#f59e0b' },
    { key: 'rejected', name: 'Rejected', value: rejected, color: '#e11d48' },
    { key: 'failed', name: 'Failed', value: failed, color: '#ef4444' },
    { key: 'processing', name: 'Processing', value: processing, color: '#3b82f6' },
  ].filter((item) => item.value > 0);

  const durations = completedJobs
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

  const acceptedReviews =
    reviewDecisionCounts.find((r) => r.decision === 'approved')?._count._all ?? 0;
  const rejectedReviews =
    reviewDecisionCounts.find((r) => r.decision === 'rejected')?._count._all ?? 0;

  return {
    summary: {
      total,
      verified,
      pendingReview,
      rejected,
      failed,
      failedProcessingAttempts: failedJobsCount,
      processing,
      successRate: Math.round(successRate * 10) / 10,
      acceptedReviews,
      rejectedReviews,
    },
    typeDistribution,
    statusDistribution,
    duplicates: {
      exact,
      near,
      rate: total > 0 ? Math.round(((exact + near) / total) * 1000) / 10 : 0,
      prevented: exact,
      clusters: duplicates.slice(0, 6).map((item) => {
        const maskedDocNum = maskDocumentNumber(item.document?.documentType, item.document?.documentNumber, {
          documentType: item.document?.documentType,
          documentName: item.document?.name,
        });
        return {
          name: `${item.document?.vendor ?? 'Workspace'} · ${maskedDocNum ?? item.document?.name ?? 'Document'}`,
          match: `${item.document?.name ?? 'Document'} ↔ ${item.otherDocumentName}`,
          similarity: item.similarity,
          verdict:
            item.verdict === 'exact'
              ? 'Exact duplicate · flagged for confirmation'
              : `Near duplicate · ${item.similarity}% similarity`,
          tone: item.verdict === 'exact' ? 'red' : 'amber',
        };
      }),
    },
    processing: {
      avgDurationMs,
      medianDurationMs,
      completedRuns: completedJobs.length,
      failedRuns: failedJobsCount,
      exportsGenerated: exports,
    },
  };
}

export async function getAnalyticsTrends(userId: string, filter: AnalyticsFilter = {}, now = new Date()) {
  const docWhere = buildDocumentWhere(userId, filter, now);
  const { start, end } = resolveDateRange(filter, now);
  const dateFilter = start || filter.to
    ? {
        ...(start ? { gte: start } : {}),
        ...(filter.to ? { lte: end } : {}),
      }
    : undefined;

  const jobDocRelationWhere: Prisma.DocumentWhereInput = {
    userId,
    ...(filter.type ? { documentType: filter.type } : {}),
  };

  const [documents, completedJobs, allJobs, reviewRecords] = await Promise.all([
    prisma.document.findMany({
      where: docWhere,
      select: { status: true, workflowState: true, documentType: true, createdAt: true },
    }),
    prisma.processingJob.findMany({
      where: {
        userId,
        status: 'completed',
        durationMs: { not: null },
        ...(dateFilter ? { createdAt: dateFilter } : {}),
        ...(filter.type ? { document: jobDocRelationWhere } : {}),
      },
      select: { durationMs: true, document: { select: { documentType: true } } },
    }),
    prisma.processingJob.findMany({
      where: {
        userId,
        status: { in: ['completed', 'failed'] },
        ...(dateFilter ? { createdAt: dateFilter } : {}),
        ...(filter.type ? { document: jobDocRelationWhere } : {}),
      },
      select: { status: true, createdAt: true },
    }),
    prisma.reviewRecord.findMany({
      where: {
        fieldKey: null,
        document: docWhere,
        ...(dateFilter ? { createdAt: dateFilter } : {}),
      },
      select: { decision: true, createdAt: true },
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
    const verifiedCount = docs.filter((doc) => canonicalStatus(doc) === 'verified').length;
    const flaggedCount = docs.filter((doc) => canonicalStatus(doc) === 'pending_review').length;
    const failedCount = docs.filter((doc) => {
      const s = canonicalStatus(doc);
      return s === 'failed' || s === 'rejected';
    }).length;
    return {
      month: monthFormat.format(month),
      processed: docs.length,
      successRate: completedRuns.length > 0 ? Math.round((verifiedCount / completedRuns.length) * 1000) / 10 : 0,
      failed: failedCount,
      flagged: flaggedCount,
    };
  });

  const buckets = buildTimeBuckets(filter, now);
  const inBucket = (ts: Date, bucket: TimeBucket) =>
    ts.getTime() >= bucket.start.getTime() && ts.getTime() <= bucket.end.getTime();

  const uploadsOverTime = buckets.map((bucket) => {
    let uploaded = 0;
    let verified = 0;
    let pendingReview = 0;
    let rejected = 0;
    let failed = 0;
    for (const doc of documents) {
      if (!inBucket(doc.createdAt, bucket)) continue;
      uploaded += 1;
      const s = canonicalStatus(doc);
      if (s === 'verified') verified += 1;
      else if (s === 'pending_review') pendingReview += 1;
      else if (s === 'rejected') rejected += 1;
      else if (s === 'failed') failed += 1;
    }
    return {
      period: bucket.label,
      uploaded,
      verified,
      pendingReview,
      rejected,
      failed,
    };
  });

  const reviewTrends = buckets.map((bucket) => {
    let accepted = 0;
    let rejected = 0;
    for (const rec of reviewRecords) {
      if (!inBucket(rec.createdAt, bucket)) continue;
      if (rec.decision === 'approved') accepted += 1;
      else if (rec.decision === 'rejected') rejected += 1;
    }
    return {
      period: bucket.label,
      accepted,
      rejected,
      total: accepted + rejected,
    };
  });

  const processingTrends = buckets.map((bucket) => {
    let succeeded = 0;
    let failed = 0;
    for (const job of allJobs) {
      if (!inBucket(job.createdAt, bucket)) continue;
      if (job.status === 'completed') succeeded += 1;
      else if (job.status === 'failed') failed += 1;
    }
    return {
      period: bucket.label,
      succeeded,
      failed,
    };
  });

  const durationByType = TYPE_ORDER.map((type) => {
    const runs = completedJobs.filter((job) => job.document.documentType === type && (job.durationMs ?? 0) > 0);
    const avg = runs.length
      ? runs.reduce((sum, job) => sum + (job.durationMs ?? 0), 0) / runs.length / 1000
      : 0;
    return { type, seconds: Math.round(avg * 10) / 10 };
  });

  return {
    daily,
    monthly: monthly.map(({ month, processed, successRate }) => ({ month, processed, successRate })),
    failureTrends: monthly.map(({ month, failed, flagged }) => ({ month, failed, flagged })),
    uploadsOverTime,
    reviewTrends,
    processingTrends,
    durationByType,
    weeklyProcessedTotal: daily.reduce((sum, item) => sum + item.documents, 0),
    weeklyVerifiedTotal: daily.reduce((sum, item) => sum + item.successful, 0),
  };
}
