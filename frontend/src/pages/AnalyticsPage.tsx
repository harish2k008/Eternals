import { useMemo } from 'react';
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
import {
  buildTypeDistribution,
  buildVerificationSummary,
  duplicateStats,
  failureTrendData,
  monthlyThroughputData,
} from '../data/analytics';
import { StatCard } from '../components/dashboard/StatCard';
import { Card } from '../components/common/Card';
import { Badge } from '../components/common/Badge';
import { ThroughputChart } from '../components/charts/ThroughputChart';
import { DocumentTypeChart } from '../components/charts/DocumentTypeChart';
import { FailureTrendsChart } from '../components/charts/FailureTrendsChart';
import { ProcessingDurationChart } from '../components/charts/ProcessingDurationChart';
import { cn } from '../utils/cn';
import { formatNumber } from '../utils/format';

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
  const summary = useMemo(() => buildVerificationSummary(documents), [documents]);
  const typeDistribution = useMemo(() => buildTypeDistribution(documents), [documents]);
  const topType = [...typeDistribution].sort((a, b) => b.value - a.value)[0];
  const duplicateSignals = duplicateStats.exact + duplicateStats.near;
  const invoiceCount = typeDistribution.find((item) => item.name === 'Invoice')?.value ?? 0;
  const peakMonth = monthlyThroughputData.reduce((best, item) =>
    item.processed > best.processed ? item : best,
  );
  const firstFailureMonth = failureTrendData[0];
  const lastFailureMonth = failureTrendData[failureTrendData.length - 1];

  return (
    <div className="space-y-3.5">
      <section className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 xl:grid-cols-4" aria-label="Analytics summary">
        <StatCard
          label="Total Documents Processed"
          value={formatNumber(summary.total)}
          icon={FileStack}
          indicatorTone="blue"
          change="+8.4%"
          trend="up"
          trendTone="positive"
          comparison="vs previous 90 days"
          footnote={
            summary.processing > 0
              ? `${formatNumber(summary.processing)} document${summary.processing === 1 ? '' : 's'} currently in progress`
              : `All ${formatNumber(summary.total)} documents are in the demo workspace`
          }
        />
        <StatCard
          label="Processing Success Rate"
          value={`${summary.successRate.toFixed(1)}%`}
          icon={ShieldCheck}
          indicatorTone="green"
          change="+1.8 pts"
          trend="up"
          trendTone="positive"
          comparison="vs previous period"
          footnote={`${formatNumber(summary.verified)} verified of ${formatNumber(summary.total - summary.processing)} completed runs`}
        />
        <StatCard
          label="Duplicate Detection"
          value={formatNumber(duplicateSignals)}
          icon={Copy}
          indicatorTone="amber"
          change="-12.5%"
          trend="down"
          trendTone="positive"
          comparison="vs previous period"
          footnote={`${duplicateStats.exact} exact · ${duplicateStats.near} near duplicates`}
        />
        <StatCard
          label="Avg. Processing Duration"
          value="42.6 sec"
          icon={Timer}
          indicatorTone="green"
          change="-11.3%"
          trend="down"
          trendTone="positive"
          comparison="vs previous period"
          footnote="Median end-to-end time: 37.2 seconds"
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
                  {formatNumber(summary.total)} documents processed across the period
                </span>
                <span className="font-medium text-slate-400">
                  Peak: {formatNumber(peakMonth.processed)} in {peakMonth.month}
                </span>
              </>
            }
          >
            <ThroughputChart />
          </Card>
        </div>
        <div className="min-w-0 xl:col-span-4">
          <Card
            title="Document Type Distribution"
            subtitle="Share of all processed documents"
            footer={
              <>
                <span className="inline-flex items-center gap-1.5">
                  <Layers size={13} className="text-slate-400" />
                  {topType ? `${topType.name}s lead with ${formatNumber(topType.value)} documents` : 'No documents yet'}
                </span>
                <span className="font-medium text-slate-400">{formatNumber(summary.total)} total</span>
              </>
            }
          >
            <DocumentTypeChart data={typeDistribution} />
          </Card>
        </div>
      </section>

      <section className="grid grid-cols-1 gap-3.5 xl:grid-cols-12" aria-label="Quality and duration analytics">
        <div className="min-w-0 xl:col-span-7">
          <Card
            title="Validation Failure Trends"
            subtitle="Failed validations and flagged exceptions by month"
            footer={
              <>
                <span className="inline-flex items-center gap-1.5">
                  <ShieldAlert size={13} className="text-red-500" />
                  Failed validations down from {firstFailureMonth.failed} in {firstFailureMonth.month} to{' '}
                  {lastFailureMonth.failed} in {lastFailureMonth.month}
                </span>
                <span className="font-medium text-slate-400">
                  {formatNumber(summary.pendingReview)} flagged now
                </span>
              </>
            }
          >
            <FailureTrendsChart />
          </Card>
        </div>
        <div className="min-w-0 xl:col-span-5">
          <Card
            title="Processing Duration"
            subtitle="Average time to verified output by document type"
            footer={
              <>
                <span className="inline-flex items-center gap-1.5">
                  <Timer size={13} className="text-slate-400" />
                  Forms are fastest at 29 seconds on average
                </span>
                <span className="font-medium text-slate-400">Report: 54s</span>
              </>
            }
          >
            <ProcessingDurationChart />
          </Card>
        </div>
      </section>

      <Card
        title="Duplicate Detection Overview"
        subtitle="Exact and near-duplicate clusters detected across all processing runs"
        actions={
          <Badge className="border-amber-200 bg-amber-50 text-amber-700" dotClassName="bg-amber-500">
            {duplicateStats.rate}% duplicate rate
          </Badge>
        }
        footer={
          <>
            <span>
              Exact duplicates are blocked from publication. Near duplicates above 85% similarity are
              flagged for review before release.
            </span>
            <span className="font-medium text-slate-400">Synthetic demo analytics</span>
          </>
        }
        bodyClassName="p-4"
      >
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          <div className="lg:col-span-4">
            <div className="grid grid-cols-2 gap-2.5">
              {[
                {
                  label: 'Exact duplicates',
                  value: formatNumber(duplicateStats.exact),
                  hint: 'Blocked automatically',
                  tile: 'border-red-200 bg-red-50/60',
                  valueTone: 'text-red-700',
                },
                {
                  label: 'Near duplicates',
                  value: formatNumber(duplicateStats.near),
                  hint: 'Similarity ≥ 85%',
                  tile: 'border-amber-200 bg-amber-50/60',
                  valueTone: 'text-amber-700',
                },
                {
                  label: 'Duplicate rate',
                  value: `${duplicateStats.rate}%`,
                  hint: 'Of all processed documents',
                  tile: 'border-slate-200 bg-slate-50/70',
                  valueTone: 'text-slate-800',
                },
                {
                  label: 'Repeats prevented',
                  value: formatNumber(duplicateStats.prevented),
                  hint: 'Stopped before release',
                  tile: 'border-emerald-200 bg-emerald-50/60',
                  valueTone: 'text-emerald-700',
                },
              ].map((item) => (
                <div key={item.label} className={cn('rounded-lg border px-3 py-3', item.tile)}>
                  <p className="text-[10px] font-semibold uppercase tracking-[0.06em] text-slate-500">
                    {item.label}
                  </p>
                  <p className={cn('mt-1.5 text-[22px] font-bold leading-none tabular-nums', item.valueTone)}>
                    {item.value}
                  </p>
                  <p className="mt-1.5 text-[10.5px] text-slate-500">{item.hint}</p>
                </div>
              ))}
            </div>
            <div className="mt-2.5 rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2.5">
              <p className="text-[10px] font-semibold uppercase tracking-[0.06em] text-slate-400">
                Volume context
              </p>
              <p className="mt-1 text-[11px] leading-relaxed text-slate-600">
                {duplicateSignals} duplicate signals were found across {formatNumber(summary.total)}{' '}
                documents. Invoices represent {invoiceCount} documents, the largest document group.
              </p>
            </div>
          </div>

          <div className="lg:col-span-8">
            <div className="mb-2 flex items-center justify-between gap-2">
              <h3 className="text-[10.5px] font-semibold uppercase tracking-[0.08em] text-slate-500">
                Top duplicate clusters
              </h3>
              <span className="text-[10.5px] text-slate-400">Similarity threshold · 85%</span>
            </div>
            <ul className="grid grid-cols-1 gap-2 md:grid-cols-2">
              {duplicateStats.clusters.map((cluster) => {
                const tone = clusterTone[cluster.tone];
                return (
                  <li key={cluster.name} className={cn('rounded-lg border p-3', tone.card)}>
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
                        {{ red: 'Exact', amber: 'Near', green: 'Cleared' }[cluster.tone]}
                      </Badge>
                    </div>
                    <div className="mt-3 flex items-center gap-2">
                      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-200/70">
                        <div
                          className={cn('h-full rounded-full', tone.bar)}
                          style={{ width: `${cluster.similarity}%` }}
                        />
                      </div>
                      <span className="w-9 text-right text-[11px] font-semibold tabular-nums text-slate-700">
                        {cluster.similarity}%
                      </span>
                    </div>
                    <p className="mt-2 text-[10.5px] font-medium text-slate-600">{cluster.verdict}</p>
                  </li>
                );
              })}
            </ul>
          </div>
        </div>
      </Card>
    </div>
  );
}
