import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  AlertTriangle,
  CalendarDays,
  CheckCircle2,
  ClipboardCheck,
  Copy,
  FileStack,
  Layers,
  Loader2,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  ShieldX,
  Timer,
  TrendingUp,
  XCircle,
} from 'lucide-react';
import { useApp } from '../hooks/useApp';
import { analyticsService } from '../services/analyticsService';
import {
  DOCUMENT_TYPES,
  type AnalyticsFilterParams,
  type AnalyticsOverview,
  type AnalyticsRange,
  type AnalyticsTrends,
  type DocumentType,
} from '../types';
import { Card } from '../components/common/Card';
import { Badge } from '../components/common/Badge';
import { Button } from '../components/common/Button';
import { EmptyState } from '../components/common/EmptyState';
import { DocumentTypeChart } from '../components/charts/DocumentTypeChart';
import { ProcessingDurationChart } from '../components/charts/ProcessingDurationChart';
import { ChartTooltip } from '../components/charts/ChartTooltip';
import { cn } from '../utils/cn';
import { formatDuration, formatNumber } from '../utils/format';

const RANGE_OPTIONS: Array<{ value: AnalyticsRange; label: string }> = [
  { value: '7d', label: 'Last 7 days' },
  { value: '30d', label: 'Last 30 days' },
  { value: '90d', label: 'Last 90 days' },
  { value: '6m', label: 'Last 6 months' },
  { value: 'all', label: 'All time' },
];

const STATUS_OPTIONS: Array<{
  value: NonNullable<AnalyticsFilterParams['status']>;
  label: string;
}> = [
  { value: 'all', label: 'All statuses' },
  { value: 'verified', label: 'Verified' },
  { value: 'pending_review', label: 'Awaiting review' },
  { value: 'rejected', label: 'Rejected' },
  { value: 'failed', label: 'Failed' },
  { value: 'processing', label: 'Processing' },
];

const clusterTone = {
  red: {
    card: 'border-red-200 bg-red-50/50',
    bar: 'bg-red-500',
    badge: 'border-red-200 bg-red-50 text-red-700',
    dot: 'bg-red-500',
  },
  amber: {
    card: 'border-amber-200 bg-amber-50/50',
    bar: 'bg-amber-500',
    badge: 'border-amber-200 bg-amber-50 text-amber-700',
    dot: 'bg-amber-500',
  },
  green: {
    card: 'border-slate-200 bg-white',
    bar: 'bg-emerald-500',
    badge: 'border-emerald-200 bg-emerald-50 text-emerald-700',
    dot: 'bg-emerald-500',
  },
};

export default function AnalyticsPage() {
  const { documents } = useApp();

  const [range, setRange] = useState<AnalyticsRange>('all');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [typeFilter, setTypeFilter] = useState<DocumentType | ''>('');
  const [statusFilter, setStatusFilter] =
    useState<NonNullable<AnalyticsFilterParams['status']>>('all');

  const [overview, setOverview] = useState<AnalyticsOverview | null>(null);
  const [trends, setTrends] = useState<AnalyticsTrends | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const requestSeqRef = useRef(0);

  const filterParams = useMemo<AnalyticsFilterParams>(
    () => ({
      range,
      ...(fromDate ? { from: fromDate } : {}),
      ...(toDate ? { to: toDate } : {}),
      ...(typeFilter ? { type: typeFilter } : {}),
      ...(statusFilter !== 'all' ? { status: statusFilter } : {}),
    }),
    [range, fromDate, toDate, typeFilter, statusFilter],
  );

  // Track status/count fingerprint so analytics refresh whenever any document status changes.
  const docsFingerprint = useMemo(
    () =>
      documents
        .map((d) => `${d.id}:${d.status}:${d.workflowState ?? ''}:${d.type}`)
        .join('|'),
    [documents],
  );

  const fetchAnalytics = useCallback(
    async (isManual = false) => {
      const seq = requestSeqRef.current + 1;
      requestSeqRef.current = seq;
      if (isManual) setRefreshing(true);
      else if (!overview) setLoading(true);
      try {
        const [ov, tr] = await Promise.all([
          analyticsService.getOverview(filterParams),
          analyticsService.getTrends(filterParams),
        ]);
        if (requestSeqRef.current !== seq) return;
        setOverview(ov);
        setTrends(tr);
        setError(null);
      } catch (err) {
        if (requestSeqRef.current !== seq) return;
        setError(err instanceof Error ? err.message : 'Unable to load analytics.');
      } finally {
        if (requestSeqRef.current === seq) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [filterParams], // eslint-disable-line react-hooks/exhaustive-deps
  );

  useEffect(() => {
    void fetchAnalytics(false);
  }, [fetchAnalytics, docsFingerprint]);

  const hasActiveFilters =
    range !== 'all' ||
    Boolean(fromDate) ||
    Boolean(toDate) ||
    Boolean(typeFilter) ||
    statusFilter !== 'all';

  const resetFilters = () => {
    setRange('all');
    setFromDate('');
    setToDate('');
    setTypeFilter('');
    setStatusFilter('all');
  };

  const summary = overview?.summary ?? {
    total: 0,
    verified: 0,
    pendingReview: 0,
    rejected: 0,
    failed: 0,
    failedProcessingAttempts: 0,
    processing: 0,
    successRate: 0,
    acceptedReviews: 0,
    rejectedReviews: 0,
  };
  const typeDistribution = overview?.typeDistribution ?? [];
  const statusDistribution = overview?.statusDistribution ?? [];
  const duplicates = overview?.duplicates ?? {
    exact: 0,
    near: 0,
    rate: 0,
    prevented: 0,
    clusters: [],
  };
  const processing = overview?.processing ?? {
    avgDurationMs: 0,
    medianDurationMs: 0,
    completedRuns: 0,
    failedRuns: 0,
    exportsGenerated: 0,
  };
  const uploadsOverTime = trends?.uploadsOverTime ?? [];
  const reviewTrends = trends?.reviewTrends ?? [];
  const processingTrends = trends?.processingTrends ?? [];
  const durationByType = (trends?.durationByType ?? []).filter((item) => item.seconds > 0);
  const topType = [...typeDistribution].sort((a, b) => b.value - a.value)[0];
  const hasUploadActivity = uploadsOverTime.some((p) => p.uploaded > 0);
  const hasReviewActivity = reviewTrends.some((p) => p.total > 0);
  const hasProcessingActivity = processingTrends.some((p) => p.succeeded > 0 || p.failed > 0);
  const duplicateSignals = duplicates.exact + duplicates.near;

  const metricTiles = [
    {
      label: 'Total Uploaded',
      value: formatNumber(summary.total),
      detail:
        summary.processing > 0
          ? `${formatNumber(summary.processing)} currently processing`
          : 'Matching current filters',
      icon: FileStack,
      tone: 'border-blue-100 bg-blue-50 text-blue-600',
    },
    {
      label: 'Verified Documents',
      value: formatNumber(summary.verified),
      detail: `${formatNumber(processing.completedRuns)} completed job${processing.completedRuns === 1 ? '' : 's'}`,
      icon: CheckCircle2,
      tone: 'border-emerald-100 bg-emerald-50 text-emerald-600',
    },
    {
      label: 'Awaiting Verification',
      value: formatNumber(summary.pendingReview),
      detail: 'Open in Human Verification',
      icon: ClipboardCheck,
      tone: 'border-amber-100 bg-amber-50 text-amber-600',
    },
    {
      label: 'Rejected Documents',
      value: formatNumber(summary.rejected),
      detail: `${formatNumber(summary.rejectedReviews)} review rejection${summary.rejectedReviews === 1 ? '' : 's'}`,
      icon: ShieldX,
      tone: 'border-rose-100 bg-rose-50 text-rose-600',
    },
    {
      label: 'Failed Processing',
      value: formatNumber(summary.failedProcessingAttempts),
      detail: `${formatNumber(summary.failed)} failed document${summary.failed === 1 ? '' : 's'}`,
      icon: XCircle,
      tone: 'border-red-100 bg-red-50 text-red-600',
    },
    {
      label: 'Verification Success Rate',
      value: `${summary.successRate.toFixed(1)}%`,
      detail:
        summary.total - summary.processing > 0
          ? `${formatNumber(summary.verified)} of ${formatNumber(summary.total - summary.processing)} finalized`
          : 'No finalized documents yet',
      icon: TrendingUp,
      tone: 'border-slate-200 bg-slate-50 text-slate-700',
    },
  ];

  return (
    <div className="space-y-3.5">
      {/* Filters bar */}
      <Card bodyClassName="p-3.5">
        <div className="flex flex-col gap-3 xl:flex-row xl:items-end xl:justify-between">
          <div className="grid flex-1 grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-5">
            <div>
              <label
                htmlFor="analytics-range"
                className="mb-1 block text-[10.5px] font-semibold uppercase tracking-wide text-slate-500"
              >
                Date range
              </label>
              <select
                id="analytics-range"
                value={range}
                onChange={(e) => {
                  setRange(e.target.value as AnalyticsRange);
                  setFromDate('');
                  setToDate('');
                }}
                className="select h-9 w-full text-[12px]"
              >
                {RANGE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label
                htmlFor="analytics-from"
                className="mb-1 block text-[10.5px] font-semibold uppercase tracking-wide text-slate-500"
              >
                From date
              </label>
              <input
                id="analytics-from"
                type="date"
                value={fromDate}
                max={toDate || undefined}
                onChange={(e) => setFromDate(e.target.value)}
                className="input h-9 w-full text-[12px]"
              />
            </div>
            <div>
              <label
                htmlFor="analytics-to"
                className="mb-1 block text-[10.5px] font-semibold uppercase tracking-wide text-slate-500"
              >
                To date
              </label>
              <input
                id="analytics-to"
                type="date"
                value={toDate}
                min={fromDate || undefined}
                onChange={(e) => setToDate(e.target.value)}
                className="input h-9 w-full text-[12px]"
              />
            </div>
            <div>
              <label
                htmlFor="analytics-type"
                className="mb-1 block text-[10.5px] font-semibold uppercase tracking-wide text-slate-500"
              >
                Document type
              </label>
              <select
                id="analytics-type"
                value={typeFilter}
                onChange={(e) => setTypeFilter(e.target.value as DocumentType | '')}
                className="select h-9 w-full text-[12px]"
              >
                <option value="">All types</option>
                {DOCUMENT_TYPES.map((type) => (
                  <option key={type} value={type}>
                    {type}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label
                htmlFor="analytics-status"
                className="mb-1 block text-[10.5px] font-semibold uppercase tracking-wide text-slate-500"
              >
                Verification status
              </label>
              <select
                id="analytics-status"
                value={statusFilter}
                onChange={(e) =>
                  setStatusFilter(e.target.value as NonNullable<AnalyticsFilterParams['status']>)
                }
                className="select h-9 w-full text-[12px]"
              >
                {STATUS_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {hasActiveFilters && (
              <Button
                variant="outline"
                size="sm"
                onClick={resetFilters}
                leftIcon={<RotateCcw size={13} />}
              >
                Reset
              </Button>
            )}
            <Button
              variant="outline"
              size="sm"
              disabled={refreshing}
              onClick={() => void fetchAnalytics(true)}
              leftIcon={<RefreshCw size={13} className={cn(refreshing && 'animate-spin')} />}
            >
              {refreshing ? 'Refreshing…' : 'Refresh'}
            </Button>
          </div>
        </div>
      </Card>

      {error && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-[12px] text-red-700">
          <span className="inline-flex items-center gap-2">
            <AlertTriangle size={14} className="shrink-0" />
            {error}
          </span>
          <Button variant="outline" size="sm" onClick={() => void fetchAnalytics(true)}>
            Retry
          </Button>
        </div>
      )}

      {loading ? (
        <Card bodyClassName="flex items-center justify-center py-16 text-[12.5px] text-slate-500">
          <Loader2 size={17} className="mr-2 animate-spin text-blue-600" />
          Loading analytics from workspace records…
        </Card>
      ) : (
        <>
          {/* Overview metrics */}
          <section
            className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6"
            aria-label="Analytics overview metrics"
          >
            {metricTiles.map((tile) => {
              const Icon = tile.icon;
              return (
                <article
                  key={tile.label}
                  className="card flex flex-col justify-between gap-2.5 p-3.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <p className="text-[10.5px] font-semibold uppercase tracking-wide text-slate-500">
                      {tile.label}
                    </p>
                    <span
                      className={cn(
                        'flex h-7 w-7 shrink-0 items-center justify-center rounded-md border',
                        tile.tone,
                      )}
                    >
                      <Icon size={14} />
                    </span>
                  </div>
                  <div>
                    <p className="text-[22px] font-bold leading-none tracking-[-0.02em] tabular-nums text-slate-900">
                      {tile.value}
                    </p>
                    <p className="mt-1.5 text-[10.5px] text-slate-500">{tile.detail}</p>
                  </div>
                </article>
              );
            })}
          </section>

          {summary.total === 0 ? (
            <Card>
              <EmptyState
                icon={FileStack}
                title={hasActiveFilters ? 'No documents match these filters' : 'No analytics data yet'}
                description={
                  hasActiveFilters
                    ? 'Adjust or reset your date range, document type, or verification status filters to see records.'
                    : 'Upload and process documents to generate real-time verification metrics and processing trends.'
                }
                action={
                  hasActiveFilters ? (
                    <Button variant="outline" size="sm" onClick={resetFilters}>
                      Reset filters
                    </Button>
                  ) : undefined
                }
              />
            </Card>
          ) : (
            <>
              {/* Row 1: Uploads over time + Verification status distribution */}
              <section
                className="grid grid-cols-1 gap-3.5 xl:grid-cols-12"
                aria-label="Upload and status analytics"
              >
                <div className="min-w-0 xl:col-span-8">
                  <Card
                    title="Document Uploads Over Time"
                    subtitle="Uploaded document volume grouped across the selected period"
                    footer={
                      <>
                        <span className="inline-flex items-center gap-1.5">
                          <CalendarDays size={13} className="text-slate-400" />
                          {formatNumber(summary.total)} total document
                          {summary.total === 1 ? '' : 's'} in range
                        </span>
                        <span className="font-medium text-slate-400">PostgreSQL records</span>
                      </>
                    }
                  >
                    {hasUploadActivity ? (
                      <div className="h-[240px] w-full">
                        <ResponsiveContainer width="100%" height="100%">
                          <BarChart
                            data={uploadsOverTime}
                            margin={{ top: 10, right: 6, left: 0, bottom: 0 }}
                          >
                            <CartesianGrid stroke="#eef2f6" strokeDasharray="3 3" vertical={false} />
                            <XAxis
                              dataKey="period"
                              axisLine={false}
                              tickLine={false}
                              tick={{ fontSize: 10.5, fill: '#94a3b8' }}
                              dy={4}
                            />
                            <YAxis
                              axisLine={false}
                              tickLine={false}
                              tick={{ fontSize: 10.5, fill: '#94a3b8' }}
                              width={34}
                              allowDecimals={false}
                            />
                            <Tooltip
                              cursor={{ fill: 'rgba(148, 163, 184, 0.08)' }}
                              content={
                                <ChartTooltip
                                  valueFormatter={(value) => `${Number(value)} docs`}
                                />
                              }
                            />
                            <Legend
                              verticalAlign="top"
                              align="right"
                              height={24}
                              iconType="circle"
                              iconSize={7}
                              wrapperStyle={{ fontSize: 10.5, color: '#64748b', top: -6 }}
                            />
                            <Bar
                              dataKey="verified"
                              stackId="uploads"
                              name="Verified"
                              fill="#10b981"
                              maxBarSize={28}
                              isAnimationActive={false}
                            />
                            <Bar
                              dataKey="pendingReview"
                              stackId="uploads"
                              name="Awaiting review"
                              fill="#f59e0b"
                              maxBarSize={28}
                              isAnimationActive={false}
                            />
                            <Bar
                              dataKey="rejected"
                              stackId="uploads"
                              name="Rejected"
                              fill="#e11d48"
                              maxBarSize={28}
                              isAnimationActive={false}
                            />
                            <Bar
                              dataKey="failed"
                              stackId="uploads"
                              name="Failed"
                              fill="#ef4444"
                              radius={[4, 4, 0, 0]}
                              maxBarSize={28}
                              isAnimationActive={false}
                            />
                          </BarChart>
                        </ResponsiveContainer>
                      </div>
                    ) : (
                      <div className="flex h-[240px] items-center justify-center text-[12px] text-slate-500">
                        No uploads recorded in the displayed buckets.
                      </div>
                    )}
                  </Card>
                </div>

                <div className="min-w-0 xl:col-span-4">
                  <Card
                    title="Verification Status Distribution"
                    subtitle="Exclusive status breakdown (no duplicate counting)"
                    footer={
                      <>
                        <span className="inline-flex items-center gap-1.5">
                          <ShieldCheck size={13} className="text-emerald-500" />
                          {summary.successRate.toFixed(1)}% verified rate
                        </span>
                        <span className="font-medium text-slate-400">
                          {formatNumber(summary.total)} total
                        </span>
                      </>
                    }
                  >
                    {statusDistribution.length > 0 ? (
                      <DocumentTypeChart data={statusDistribution} />
                    ) : (
                      <div className="flex h-[224px] items-center justify-center text-[12px] text-slate-500">
                        No documents yet.
                      </div>
                    )}
                  </Card>
                </div>
              </section>

              {/* Row 2: Document-type distribution + Human verification trends */}
              <section
                className="grid grid-cols-1 gap-3.5 xl:grid-cols-12"
                aria-label="Document type and review trends"
              >
                <div className="min-w-0 xl:col-span-4">
                  <Card
                    title="Document-Type Distribution"
                    subtitle="Classification mix across filtered documents"
                    footer={
                      <>
                        <span className="inline-flex items-center gap-1.5">
                          <Layers size={13} className="text-slate-400" />
                          {topType ? `${topType.name} leads (${topType.value})` : 'No documents'}
                        </span>
                        <span className="font-medium text-slate-400">
                          {typeDistribution.length} categor{typeDistribution.length === 1 ? 'y' : 'ies'}
                        </span>
                      </>
                    }
                  >
                    {typeDistribution.length > 0 ? (
                      <DocumentTypeChart data={typeDistribution} />
                    ) : (
                      <div className="flex h-[224px] items-center justify-center text-[12px] text-slate-500">
                        No categorized documents yet.
                      </div>
                    )}
                  </Card>
                </div>

                <div className="min-w-0 xl:col-span-8">
                  <Card
                    title="Human Verification Trends"
                    subtitle="Document-level reviewer decisions recorded in review history"
                    footer={
                      <>
                        <span className="inline-flex items-center gap-1.5">
                          <ClipboardCheck size={13} className="text-slate-400" />
                          {formatNumber(summary.acceptedReviews)} accepted ·{' '}
                          {formatNumber(summary.rejectedReviews)} rejected
                        </span>
                        <span className="font-medium text-slate-400">Review records</span>
                      </>
                    }
                  >
                    {hasReviewActivity ? (
                      <div className="h-[224px] w-full">
                        <ResponsiveContainer width="100%" height="100%">
                          <BarChart
                            data={reviewTrends}
                            margin={{ top: 10, right: 6, left: 0, bottom: 0 }}
                          >
                            <CartesianGrid stroke="#eef2f6" strokeDasharray="3 3" vertical={false} />
                            <XAxis
                              dataKey="period"
                              axisLine={false}
                              tickLine={false}
                              tick={{ fontSize: 10.5, fill: '#94a3b8' }}
                              dy={4}
                            />
                            <YAxis
                              axisLine={false}
                              tickLine={false}
                              tick={{ fontSize: 10.5, fill: '#94a3b8' }}
                              width={34}
                              allowDecimals={false}
                            />
                            <Tooltip
                              cursor={{ fill: 'rgba(148, 163, 184, 0.08)' }}
                              content={
                                <ChartTooltip
                                  valueFormatter={(value) => `${Number(value)} decisions`}
                                />
                              }
                            />
                            <Legend
                              verticalAlign="top"
                              align="right"
                              height={24}
                              iconType="circle"
                              iconSize={7}
                              wrapperStyle={{ fontSize: 10.5, color: '#64748b', top: -6 }}
                            />
                            <Bar
                              dataKey="accepted"
                              name="Accepted"
                              fill="#10b981"
                              radius={[4, 4, 0, 0]}
                              maxBarSize={22}
                              isAnimationActive={false}
                            />
                            <Bar
                              dataKey="rejected"
                              name="Rejected"
                              fill="#e11d48"
                              radius={[4, 4, 0, 0]}
                              maxBarSize={22}
                              isAnimationActive={false}
                            />
                          </BarChart>
                        </ResponsiveContainer>
                      </div>
                    ) : (
                      <div className="flex h-[224px] items-center justify-center text-[12px] text-slate-500">
                        No human verification decisions recorded in this period yet.
                      </div>
                    )}
                  </Card>
                </div>
              </section>

              {/* Row 3: Processing success/failure trends + Average processing duration */}
              <section
                className="grid grid-cols-1 gap-3.5 xl:grid-cols-12"
                aria-label="Processing outcome and duration analytics"
              >
                <div className="min-w-0 xl:col-span-7">
                  <Card
                    title="Processing Success &amp; Failure Trends"
                    subtitle="Actual pipeline job outcomes (completed vs. failed runs)"
                    footer={
                      <>
                        <span className="inline-flex items-center gap-1.5">
                          <Timer size={13} className="text-slate-400" />
                          Avg. duration:{' '}
                          {processing.avgDurationMs > 0
                            ? formatDuration(processing.avgDurationMs)
                            : '—'}
                          {processing.medianDurationMs > 0
                            ? ` · Median ${formatDuration(processing.medianDurationMs)}`
                            : ''}
                        </span>
                        <span className="font-medium text-slate-400">
                          {formatNumber(processing.completedRuns)} succeeded ·{' '}
                          {formatNumber(processing.failedRuns)} failed
                        </span>
                      </>
                    }
                  >
                    {hasProcessingActivity ? (
                      <div className="h-[256px] w-full">
                        <ResponsiveContainer width="100%" height="100%">
                          <BarChart
                            data={processingTrends}
                            margin={{ top: 10, right: 6, left: 0, bottom: 0 }}
                          >
                            <CartesianGrid stroke="#eef2f6" strokeDasharray="3 3" vertical={false} />
                            <XAxis
                              dataKey="period"
                              axisLine={false}
                              tickLine={false}
                              tick={{ fontSize: 10.5, fill: '#94a3b8' }}
                              dy={4}
                            />
                            <YAxis
                              axisLine={false}
                              tickLine={false}
                              tick={{ fontSize: 10.5, fill: '#94a3b8' }}
                              width={34}
                              allowDecimals={false}
                            />
                            <Tooltip
                              cursor={{ fill: 'rgba(148, 163, 184, 0.08)' }}
                              content={
                                <ChartTooltip
                                  valueFormatter={(value) => `${Number(value)} runs`}
                                />
                              }
                            />
                            <Legend
                              verticalAlign="top"
                              align="right"
                              height={24}
                              iconType="circle"
                              iconSize={7}
                              wrapperStyle={{ fontSize: 10.5, color: '#64748b', top: -6 }}
                            />
                            <Bar
                              dataKey="succeeded"
                              name="Completed runs"
                              fill="#1f2937"
                              radius={[4, 4, 0, 0]}
                              maxBarSize={22}
                              isAnimationActive={false}
                            />
                            <Bar
                              dataKey="failed"
                              name="Failed runs"
                              fill="#ef4444"
                              radius={[4, 4, 0, 0]}
                              maxBarSize={22}
                              isAnimationActive={false}
                            />
                          </BarChart>
                        </ResponsiveContainer>
                      </div>
                    ) : (
                      <div className="flex h-[256px] items-center justify-center text-[12px] text-slate-500">
                        No completed or failed processing runs in this period.
                      </div>
                    )}
                  </Card>
                </div>

                <div className="min-w-0 xl:col-span-5">
                  <Card
                    title="Average Processing Duration by Type"
                    subtitle="End-to-end execution time from completed pipeline jobs"
                    footer={
                      <span className="inline-flex items-center gap-1.5">
                        <Copy size={13} className="text-slate-400" />
                        {formatNumber(duplicateSignals)} duplicate signal
                        {duplicateSignals === 1 ? '' : 's'} ({duplicates.rate.toFixed(1)}% rate) ·{' '}
                        {formatNumber(processing.exportsGenerated)} export
                        {processing.exportsGenerated === 1 ? '' : 's'}
                      </span>
                    }
                  >
                    {durationByType.length > 0 ? (
                      <ProcessingDurationChart data={durationByType} />
                    ) : (
                      <div className="flex h-[256px] items-center justify-center text-[12px] text-slate-500">
                        No completed processing runs yet.
                      </div>
                    )}
                  </Card>
                </div>
              </section>

              {/* Duplicate detection signals */}
              <Card
                title="Duplicate Detection Signals"
                subtitle="Exact SHA-256 and near-text duplicates recorded during pipeline runs"
              >
                {duplicates.clusters.length > 0 ? (
                  <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2 xl:grid-cols-3">
                    {duplicates.clusters.map((cluster, idx) => {
                      const tone = clusterTone[cluster.tone] ?? clusterTone.amber;
                      return (
                        <div
                          key={`${cluster.name}-${idx}`}
                          className={cn('rounded-lg border p-3', tone.card)}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <p className="truncate text-[12px] font-semibold text-slate-800">
                                {cluster.name}
                              </p>
                              <p className="mt-0.5 truncate text-[10.5px] text-slate-500">
                                {cluster.match}
                              </p>
                            </div>
                            <Badge className={tone.badge} dotClassName={tone.dot}>
                              {cluster.similarity}%
                            </Badge>
                          </div>
                          <div className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-white/80">
                            <div
                              className={cn('h-full rounded-full', tone.bar)}
                              style={{ width: `${Math.min(100, cluster.similarity)}%` }}
                            />
                          </div>
                          <p className="mt-2 text-[10.5px] text-slate-600">{cluster.verdict}</p>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <p className="py-6 text-center text-[12px] text-slate-500">
                    No duplicate documents detected in the selected range.
                  </p>
                )}
              </Card>
            </>
          )}
        </>
      )}
    </div>
  );
}
