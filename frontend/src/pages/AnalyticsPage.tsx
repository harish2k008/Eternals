import { useEffect, useState } from 'react';
import {
  CalendarDays,
  Copy,
  FileStack,
  Layers,
  ShieldAlert,
  ShieldCheck,
  Timer,
} from 'lucide-react';
import { useApp } from '../hooks/useApp';
import { analyticsService } from '../services/analyticsService';
import type { AnalyticsOverview, AnalyticsTrends } from '../types';
import { StatCard } from '../components/dashboard/StatCard';
import { Card } from '../components/common/Card';
import { Badge } from '../components/common/Badge';
import { ThroughputChart } from '../components/charts/ThroughputChart';
import { DocumentTypeChart } from '../components/charts/DocumentTypeChart';
import { FailureTrendsChart } from '../components/charts/FailureTrendsChart';
import { ProcessingDurationChart } from '../components/charts/ProcessingDurationChart';
import { cn } from '../utils/cn';
import { formatDuration, formatNumber } from '../utils/format';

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
  const [overview, setOverview] = useState<AnalyticsOverview | null>(null);
  const [trends, setTrends] = useState<AnalyticsTrends | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    Promise.all([analyticsService.getOverview(), analyticsService.getTrends()])
      .then(([ov, tr]) => {
        if (!active) return;
        setOverview(ov);
        setTrends(tr);
        setError(null);
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Unable to load analytics.');
      });
    return () => {
      active = false;
    };
  }, [documents]);

  const summary = overview?.summary ?? {
    total: 0,
    verified: 0,
    pendingReview: 0,
    failed: 0,
    processing: 0,
    successRate: 0,
  };
  const typeDistribution = overview?.typeDistribution ?? [];
  const duplicates = overview?.duplicates ?? { exact: 0, near: 0, rate: 0, prevented: 0, clusters: [] };
  const processing = overview?.processing ?? { avgDurationMs: 0, medianDurationMs: 0, completedRuns: 0, exportsGenerated: 0 };
  const monthly = trends?.monthly ?? [];
  const failureTrends = trends?.failureTrends ?? [];
  const durationByType = (trends?.durationByType ?? []).filter((item) => item.seconds > 0);
  const topType = [...typeDistribution].sort((a, b) => b.value - a.value)[0];
  const duplicateSignals = duplicates.exact + duplicates.near;
  const peakMonth = monthly.reduce<{ month: string; processed: number }>(
    (best, item) => (item.processed > best.processed ? item : best),
    { month: '—', processed: 0 },
  );

  return (
    <div className="space-y-3.5">
      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-[12px] text-red-700">
          {error}
        </div>
      )}
      <section className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 xl:grid-cols-4" aria-label="Analytics summary">
        <StatCard
          label="Total Documents Processed"
          value={formatNumber(summary.total)}
          icon={FileStack}
          indicatorTone="blue"
          change={`${formatNumber(processing.completedRuns)} runs`}
          trend="up"
          trendTone="neutral"
          comparison=""
          footnote={
            summary.processing > 0
              ? `${formatNumber(summary.processing)} document${summary.processing === 1 ? '' : 's'} currently in progress`
              : summary.total === 0
                ? 'No documents uploaded yet'
                : `All ${formatNumber(summary.total)} documents belong to your account`
          }
        />
        <StatCard
          label="Processing Success Rate"
          value={`${summary.successRate.toFixed(1)}%`}
          icon={ShieldCheck}
          indicatorTone="green"
          change={`${formatNumber(summary.verified)} verified`}
          trend="up"
          trendTone={summary.successRate >= 80 ? 'positive' : 'neutral'}
          comparison=""
          footnote={`${formatNumber(summary.verified)} verified of ${formatNumber(summary.total - summary.processing)} completed runs`}
        />
        <StatCard
          label="Duplicate Detection"
          value={formatNumber(duplicateSignals)}
          icon={Copy}
          indicatorTone="amber"
          change={`${duplicates.rate.toFixed(1)}% rate`}
          trend="down"
          trendTone={duplicateSignals > 0 ? 'neutral' : 'positive'}
          comparison=""
          footnote={`${duplicates.exact} exact · ${duplicates.near} near duplicates`}
        />
        <StatCard
          label="Avg. Processing Duration"
          value={processing.avgDurationMs > 0 ? formatDuration(processing.avgDurationMs) : '—'}
          icon={Timer}
          indicatorTone="green"
          change={`${formatNumber(processing.completedRuns)} completed`}
          trend="down"
          trendTone="neutral"
          comparison=""
          footnote={
            processing.medianDurationMs > 0
              ? `Median end-to-end time: ${formatDuration(processing.medianDurationMs)}`
              : 'Complete a processing job to see timings'
          }
        />
      </section>

      <section className="grid grid-cols-1 gap-3.5 xl:grid-cols-12" aria-label="Volume and type analytics">
        <div className="min-w-0 xl:col-span-8">
          <Card
            title="Processing Throughput"
            subtitle="Monthly document volume and success rate · last 6 months"
            footer={
              <>
                <span className="inline-flex items-center gap-1.5">
                  <CalendarDays size={13} className="text-slate-400" />
                  Peak month: {peakMonth.month} ({formatNumber(peakMonth.processed)} documents)
                </span>
                <span className="font-medium text-slate-400">Live database metrics</span>
              </>
            }
          >
            <ThroughputChart data={monthly} />
          </Card>
        </div>

        <div className="min-w-0 xl:col-span-4">
          <Card
            title="Document Types"
            subtitle="Distribution across your uploaded documents"
            footer={
              <>
                <span className="inline-flex items-center gap-1.5">
                  <Layers size={13} className="text-slate-400" />
                  {topType ? `${topType.name} leads (${topType.value})` : 'No documents yet'}
                </span>
                <span className="font-medium text-slate-400">{formatNumber(summary.total)} total</span>
              </>
            }
          >
            <DocumentTypeChart data={typeDistribution} />
          </Card>
        </div>
      </section>

      <section className="grid grid-cols-1 gap-3.5 xl:grid-cols-12" aria-label="Failure and duration analytics">
        <div className="min-w-0 xl:col-span-7">
          <Card
            title="Validation Failure &amp; Review Trends"
            subtitle="Monthly failed validations and documents flagged for review"
            footer={
              <>
                <span className="inline-flex items-center gap-1.5">
                  <ShieldAlert size={13} className="text-amber-500" />
                  {formatNumber(summary.failed)} failed · {formatNumber(summary.pendingReview)} awaiting review
                </span>
              </>
            }
          >
            <FailureTrendsChart data={failureTrends} />
          </Card>
        </div>

        <div className="min-w-0 xl:col-span-5">
          <Card
            title="Average Processing Duration by Type"
            subtitle="Real end-to-end execution duration from completed jobs"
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

      <Card
        title="Duplicate Detection Signals"
        subtitle="Exact checksum and near-text duplicates detected during pipeline runs"
      >
        {duplicates.clusters.length > 0 ? (
          <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2 xl:grid-cols-3">
            {duplicates.clusters.map((cluster, idx) => {
              const tone = clusterTone[cluster.tone] ?? clusterTone.amber;
              return (
                <div key={`${cluster.name}-${idx}`} className={cn('rounded-lg border p-3', tone.card)}>
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-[12px] font-semibold text-slate-800">{cluster.name}</p>
                      <p className="mt-0.5 truncate text-[10.5px] text-slate-500">{cluster.match}</p>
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
            No duplicate documents detected in your workspace.
          </p>
        )}
      </Card>
    </div>
  );
}
