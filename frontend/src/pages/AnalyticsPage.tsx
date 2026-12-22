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
  ClipboardCheck,
  Copy,
  FileStack,
  Layers,
  Loader2,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Timer,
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
    bar: 'bg-red-600',
    badge: 'border-red-200 bg-red-50 text-red-700',
    dot: 'bg-red-500',
  },
  amber: {
    bar: 'bg-amber-500',
    badge: 'border-amber-200 bg-amber-50 text-amber-800',
    dot: 'bg-amber-500',
  },
  green: {
    bar: 'bg-emerald-600',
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
      label: 'Total uploaded',
      value: formatNumber(summary.total),
      detail:
        summary.processing > 0
          ? `${formatNumber(summary.processing)} currently processing`
          : 'Matching current filters',
      dot: 'bg-slate-400',
    },
    {
      label: 'Verified',
      value: formatNumber(summary.verified),
      detail: `${formatNumber(processing.completedRuns)} completed job${processing.completedRuns === 1 ? '' : 's'}`,
      dot: 'bg-emerald-500',
    },
    {
      label: 'Awaiting review',
      value: formatNumber(summary.pendingReview),
      detail: 'Open in Human Verification',
      dot: 'bg-amber-500',
    },
    {
      label: 'Rejected',
      value: formatNumber(summary.rejected),
      detail: `${formatNumber(summary.rejectedReviews)} review rejection${summary.rejectedReviews === 1 ? '' : 's'}`,
      dot: 'bg-rose-500',
    },
    {
      label: 'Failed attempts',
      value: formatNumber(summary.failedProcessingAttempts),
      detail: `${formatNumber(summary.failed)} failed document${summary.failed === 1 ? '' : 's'}`,
      dot: 'bg-red-500',
    },
    {
      label: 'Success rate',
      value: `${summary.successRate.toFixed(1)}%`,
      detail:
        summary.total - summary.processing > 0
          ? `${formatNumber(summary.verified)} of ${formatNumber(summary.total - summary.processing)} finalized`
          : 'No finalized documents yet',
      dot: 'bg-emerald-600',
    },
  ];

  return (
    <div className="min-w-0">
      {/* Page Header Band */}
      <header className="flex flex-col justify-between gap-4 px-5 pb-4 pt-6 sm:flex-row sm:items-end sm:px-7">
        <div>
          <h2 className="page-heading">Analytics</h2>
          <p className="mt-1 text-[12.5px] text-zinc-500">
            Verification outcomes, upload throughput, review activity, and duplicate detection from PostgreSQL records.
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {hasActiveFilters && (
            <Button
              variant="outline"
              size="sm"
              onClick={resetFilters}
              leftIcon={<RotateCcw size={13} />}
            >
              Reset filters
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
      </header>

      {/* Flush Filter Band */}
      <div className="border-y border-zinc-200 bg-surface px-5 py-3 sm:px-7">
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-5">
          <div>
            <label htmlFor="analytics-range" className="label">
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
              className="select w-full text-[12px]"
            >
              {RANGE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="analytics-from" className="label">
              From date
            </label>
            <input
              id="analytics-from"
              type="date"
              value={fromDate}
              max={toDate || undefined}
              onChange={(e) => setFromDate(e.target.value)}
              className="input w-full text-[12px]"
            />
          </div>
          <div>
            <label htmlFor="analytics-to" className="label">
              To date
            </label>
            <input
              id="analytics-to"
              type="date"
              value={toDate}
              min={fromDate || undefined}
              onChange={(e) => setToDate(e.target.value)}
              className="input w-full text-[12px]"
            />
          </div>
          <div>
            <label htmlFor="analytics-type" className="label">
              Document type
            </label>
            <select
              id="analytics-type"
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value as DocumentType | '')}
              className="select w-full text-[12px]"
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
            <label htmlFor="analytics-status" className="label">
              Verification status
            </label>
            <select
              id="analytics-status"
              value={statusFilter}
              onChange={(e) =>
                setStatusFilter(e.target.value as NonNullable<AnalyticsFilterParams['status']>)
              }
              className="select w-full text-[12px]"
            >
              {STATUS_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {error && (
        <div className="mx-5 mt-4 flex flex-wrap items-center justify-between gap-2 rounded-[4px] border border-red-200 bg-red-50 px-3.5 py-2.5 text-[12px] text-red-800 sm:mx-7">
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
        <div className="flex items-center justify-center py-20 text-[12.5px] text-zinc-500">
          <Loader2 size={17} className="mr-2 animate-spin text-zinc-700" />
          Loading analytics from workspace records…
        </div>
      ) : (
        <>
          {/* Open 6-Metric Hairline Ledger */}
          <section
            className="grid grid-cols-2 divide-x divide-y divide-zinc-200 border-b border-zinc-200 sm:grid-cols-3 xl:grid-cols-6 xl:divide-y-0"
            aria-label="Analytics overview metrics"
          >
            {metricTiles.map((tile) => (
              <article key={tile.label} className="px-5 py-4">
                <p className="flex items-center gap-1.5 text-[11.5px] font-medium text-zinc-500">
                  <span className={cn('h-1.5 w-1.5 shrink-0 rounded-full', tile.dot)} />
                  <span className="truncate">{tile.label}</span>
                </p>
                <p className="mt-2 font-mono text-[22px] font-semibold leading-none tracking-[-0.025em] tabular-nums text-zinc-950">
                  {tile.value}
                </p>
                <p className="mt-1.5 text-[11px] text-zinc-400">{tile.detail}</p>
              </article>
            ))}
          </section>

          {summary.total === 0 ? (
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
              className="py-16"
            />
          ) : (
            <div className="divide-y divide-zinc-200">
              {/* Row 1: Uploads over time + Status distribution */}
              <section
                className="grid grid-cols-1 divide-y divide-zinc-200 xl:grid-cols-12 xl:divide-x xl:divide-y-0"
                aria-label="Upload and status analytics"
              >
                <div className="min-w-0 px-5 py-6 sm:px-7 xl:col-span-8">
                  <header className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
                    <div>
                      <h3 className="section-heading">Document uploads over time</h3>
                      <p className="mt-0.5 text-[11.5px] text-zinc-500">
                        Uploaded volume grouped across the selected period
                      </p>
                    </div>
                    <span className="inline-flex items-center gap-1.5 font-mono text-[11px] text-zinc-500">
                      <CalendarDays size={12.5} className="text-zinc-400" />
                      {formatNumber(summary.total)} docs
                    </span>
                  </header>
                    {hasUploadActivity ? (
                      <div className="h-[240px] w-full">
                        <ResponsiveContainer width="100%" height="100%">
                          <BarChart
                            data={uploadsOverTime}
                            margin={{ top: 10, right: 6, left: 0, bottom: 0 }}
                          >
                            <CartesianGrid stroke="#f1f5f9" vertical={false} />
                            <XAxis
                              dataKey="period"
                              axisLine={false}
                              tickLine={false}
                              tick={{ fontSize: 10.5, fill: '#64748b' }}
                              dy={4}
                            />
                            <YAxis
                              axisLine={false}
                              tickLine={false}
                              tick={{ fontSize: 10.5, fill: '#64748b' }}
                              width={32}
                              allowDecimals={false}
                            />
                            <Tooltip
                              cursor={{ fill: 'rgba(15, 23, 42, 0.04)' }}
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
                              iconType="square"
                              iconSize={8}
                              wrapperStyle={{ fontSize: 10.5, color: '#64748b', top: -6 }}
                            />
                            <Bar
                              dataKey="verified"
                              stackId="uploads"
                              name="Verified"
                              fill="#059669"
                              maxBarSize={26}
                              isAnimationActive={false}
                            />
                            <Bar
                              dataKey="pendingReview"
                              stackId="uploads"
                              name="Awaiting review"
                              fill="#d97706"
                              maxBarSize={26}
                              isAnimationActive={false}
                            />
                            <Bar
                              dataKey="rejected"
                              stackId="uploads"
                              name="Rejected"
                              fill="#be123c"
                              maxBarSize={26}
                              isAnimationActive={false}
                            />
                            <Bar
                              dataKey="failed"
                              stackId="uploads"
                              name="Failed"
                              fill="#dc2626"
                              radius={[2, 2, 0, 0]}
                              maxBarSize={26}
                              isAnimationActive={false}
                            />
                          </BarChart>
                        </ResponsiveContainer>
                      </div>
                  ) : (
                      <div className="flex h-[240px] items-center justify-center text-[12px] text-zinc-500">
                        No uploads recorded in the displayed buckets.
                      </div>
                    )}
                </div>

                <div className="min-w-0 px-5 py-6 sm:px-6 xl:col-span-4">
                  <header className="mb-4 flex items-baseline justify-between gap-2">
                    <div>
                      <h3 className="section-heading">Status distribution</h3>
                      <p className="mt-0.5 text-[11.5px] text-zinc-500">
                        Exclusive status breakdown
                      </p>
                    </div>
                    <span className="inline-flex items-center gap-1 font-mono text-[11px] text-emerald-700">
                      <ShieldCheck size={12.5} />
                      {summary.successRate.toFixed(1)}%
                    </span>
                  </header>
                  {statusDistribution.length > 0 ? (
                    <DocumentTypeChart data={statusDistribution} />
                  ) : (
                    <div className="flex h-[224px] items-center justify-center text-[12px] text-zinc-500">
                      No documents yet.
                    </div>
                  )}
                </div>
              </section>

              {/* Row 2: Document-type distribution + Human verification trends */}
              <section
                className="grid grid-cols-1 divide-y divide-zinc-200 xl:grid-cols-12 xl:divide-x xl:divide-y-0"
                aria-label="Document type and review trends"
              >
                <div className="min-w-0 px-5 py-6 sm:px-7 xl:col-span-4">
                  <header className="mb-4 flex items-baseline justify-between gap-2">
                    <div>
                      <h3 className="section-heading">Document types</h3>
                      <p className="mt-0.5 text-[11.5px] text-zinc-500">
                        {topType ? `${topType.name} leads (${topType.value})` : 'Classification mix'}
                      </p>
                    </div>
                    <span className="inline-flex items-center gap-1 font-mono text-[11px] text-zinc-400">
                      <Layers size={12} />
                      {typeDistribution.length}
                    </span>
                  </header>
                  {typeDistribution.length > 0 ? (
                    <DocumentTypeChart data={typeDistribution} />
                  ) : (
                    <div className="flex h-[224px] items-center justify-center text-[12px] text-zinc-500">
                      No categorized documents yet.
                    </div>
                  )}
                </div>

                <div className="min-w-0 px-5 py-6 sm:px-6 xl:col-span-8">
                  <header className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
                    <div>
                      <h3 className="section-heading">Human verification trends</h3>
                      <p className="mt-0.5 text-[11.5px] text-zinc-500">
                        Document-level decisions recorded in review history
                      </p>
                    </div>
                    <span className="inline-flex items-center gap-1.5 font-mono text-[11px] text-zinc-500">
                      <ClipboardCheck size={12.5} className="text-zinc-400" />
                      {formatNumber(summary.acceptedReviews)} accepted · {formatNumber(summary.rejectedReviews)} rejected
                    </span>
                  </header>
                    {hasReviewActivity ? (
                      <div className="h-[224px] w-full">
                        <ResponsiveContainer width="100%" height="100%">
                          <BarChart
                            data={reviewTrends}
                            margin={{ top: 10, right: 6, left: 0, bottom: 0 }}
                          >
                            <CartesianGrid stroke="#f1f5f9" vertical={false} />
                            <XAxis
                              dataKey="period"
                              axisLine={false}
                              tickLine={false}
                              tick={{ fontSize: 10.5, fill: '#64748b' }}
                              dy={4}
                            />
                            <YAxis
                              axisLine={false}
                              tickLine={false}
                              tick={{ fontSize: 10.5, fill: '#64748b' }}
                              width={32}
                              allowDecimals={false}
                            />
                            <Tooltip
                              cursor={{ fill: 'rgba(15, 23, 42, 0.04)' }}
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
                              iconType="square"
                              iconSize={8}
                              wrapperStyle={{ fontSize: 10.5, color: '#64748b', top: -6 }}
                            />
                            <Bar
                              dataKey="accepted"
                              name="Accepted"
                              fill="#059669"
                              radius={[2, 2, 0, 0]}
                              maxBarSize={22}
                              isAnimationActive={false}
                            />
                            <Bar
                              dataKey="rejected"
                              name="Rejected"
                              fill="#be123c"
                              radius={[2, 2, 0, 0]}
                              maxBarSize={22}
                              isAnimationActive={false}
                            />
                          </BarChart>
                        </ResponsiveContainer>
                      </div>
                    ) : (
                      <div className="flex h-[224px] items-center justify-center text-[12px] text-zinc-500">
                        No human verification decisions recorded in this period yet.
                      </div>
                    )}
                </div>
              </section>

              {/* Row 3: Processing success/failure trends + Average duration */}
              <section
                className="grid grid-cols-1 divide-y divide-zinc-200 xl:grid-cols-12 xl:divide-x xl:divide-y-0"
                aria-label="Processing outcome and duration analytics"
              >
                <div className="min-w-0 px-5 py-6 sm:px-7 xl:col-span-7">
                  <header className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
                    <div>
                      <h3 className="section-heading">Processing outcomes</h3>
                      <p className="mt-0.5 text-[11.5px] text-zinc-500">
                        Completed vs. failed pipeline runs
                      </p>
                    </div>
                    <span className="inline-flex items-center gap-1.5 font-mono text-[11px] text-zinc-500">
                      <Timer size={12.5} className="text-zinc-400" />
                      avg {processing.avgDurationMs > 0 ? formatDuration(processing.avgDurationMs) : '—'}
                      {processing.medianDurationMs > 0 ? ` · med ${formatDuration(processing.medianDurationMs)}` : ''}
                    </span>
                  </header>
                    {hasProcessingActivity ? (
                      <div className="h-[256px] w-full">
                        <ResponsiveContainer width="100%" height="100%">
                          <BarChart
                            data={processingTrends}
                            margin={{ top: 10, right: 6, left: 0, bottom: 0 }}
                          >
                            <CartesianGrid stroke="#f1f5f9" vertical={false} />
                            <XAxis
                              dataKey="period"
                              axisLine={false}
                              tickLine={false}
                              tick={{ fontSize: 10.5, fill: '#64748b' }}
                              dy={4}
                            />
                            <YAxis
                              axisLine={false}
                              tickLine={false}
                              tick={{ fontSize: 10.5, fill: '#64748b' }}
                              width={32}
                              allowDecimals={false}
                            />
                            <Tooltip
                              cursor={{ fill: 'rgba(15, 23, 42, 0.04)' }}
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
                              iconType="square"
                              iconSize={8}
                              wrapperStyle={{ fontSize: 10.5, color: '#64748b', top: -6 }}
                            />
                            <Bar
                              dataKey="succeeded"
                              name="Completed runs"
                              fill="#334155"
                              radius={[2, 2, 0, 0]}
                              maxBarSize={22}
                              isAnimationActive={false}
                            />
                            <Bar
                              dataKey="failed"
                              name="Failed runs"
                              fill="#dc2626"
                              radius={[2, 2, 0, 0]}
                              maxBarSize={22}
                              isAnimationActive={false}
                            />
                          </BarChart>
                        </ResponsiveContainer>
                      </div>
                    ) : (
                      <div className="flex h-[256px] items-center justify-center text-[12px] text-zinc-500">
                        No completed or failed processing runs in this period.
                      </div>
                    )}
                </div>

                <div className="min-w-0 px-5 py-6 sm:px-6 xl:col-span-5">
                  <header className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
                    <div>
                      <h3 className="section-heading">Processing duration by type</h3>
                      <p className="mt-0.5 text-[11.5px] text-zinc-500">
                        End-to-end execution time per completed job
                      </p>
                    </div>
                    <span className="inline-flex items-center gap-1 font-mono text-[11px] text-zinc-400">
                      <Copy size={12} />
                      {formatNumber(duplicateSignals)} dup ({duplicates.rate.toFixed(1)}%)
                    </span>
                  </header>
                  {durationByType.length > 0 ? (
                    <ProcessingDurationChart data={durationByType} />
                  ) : (
                    <div className="flex h-[256px] items-center justify-center text-[12px] text-zinc-500">
                      No completed processing runs yet.
                    </div>
                  )}
                </div>
              </section>

              {/* Duplicate detection signals */}
              <section className="min-w-0">
                <header className="px-5 pb-3 pt-6 sm:px-7">
                  <h3 className="section-heading">Duplicate detection signals</h3>
                  <p className="mt-0.5 text-[11.5px] text-zinc-500">
                    Exact SHA-256 and near-text duplicates recorded during pipeline runs
                  </p>
                </header>
                {duplicates.clusters.length > 0 ? (
                  <div className="overflow-x-auto border-t border-zinc-200/80">
                    <table className="w-full min-w-[640px] border-collapse text-left text-[12px]">
                      <thead>
                        <tr className="border-b border-zinc-200/80 bg-surface text-[11px] font-medium text-zinc-500">
                          <th className="py-2 pl-5 pr-4 sm:pl-7">Document</th>
                          <th className="px-4 py-2">Matched against</th>
                          <th className="px-4 py-2">Similarity</th>
                          <th className="py-2 pl-4 pr-5 sm:pr-7">Verdict</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-zinc-100">
                        {duplicates.clusters.map((cluster, idx) => {
                          const tone = clusterTone[cluster.tone] ?? clusterTone.amber;
                          return (
                            <tr key={`${cluster.name}-${idx}`} className="hover:bg-surface/60">
                              <td className="py-2.5 pl-5 pr-4 font-medium text-zinc-900 sm:pl-7">{cluster.name}</td>
                              <td className="px-4 py-2.5 text-zinc-500">{cluster.match}</td>
                              <td className="px-4 py-2.5">
                                <div className="flex items-center gap-2.5">
                                  <div className="h-[5px] w-24 overflow-hidden rounded-[2px] bg-zinc-100">
                                    <div
                                      className={cn('h-full rounded-[2px]', tone.bar)}
                                      style={{ width: `${Math.min(100, cluster.similarity)}%` }}
                                    />
                                  </div>
                                  <Badge className={tone.badge} dotClassName={tone.dot}>
                                    {cluster.similarity}%
                                  </Badge>
                                </div>
                              </td>
                              <td className="py-2.5 pl-4 pr-5 text-zinc-600 sm:pr-7">{cluster.verdict}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <p className="border-t border-zinc-100 py-8 text-center text-[12px] text-zinc-500">
                    No duplicate documents detected in the selected range.
                  </p>
                )}
              </section>
            </div>
          )}
        </>
      )}
    </div>
  );
}
