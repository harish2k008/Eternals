import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  FileStack,
  ShieldAlert,
  ShieldCheck,
  Timer,
  UploadCloud,
} from 'lucide-react';
import { useApp } from '../hooks/useApp';
import { analyticsService } from '../services/analyticsService';
import type { AnalyticsOverview, AnalyticsTrends } from '../types';
import { StatCard } from '../components/dashboard/StatCard';
import { RecentDocuments } from '../components/dashboard/RecentDocuments';
import { ProcessingActivity } from '../components/dashboard/ProcessingActivity';
import { ProcessingTrendChart } from '../components/charts/ProcessingTrendChart';
import { VerificationChart } from '../components/charts/VerificationChart';
import { formatNumber } from '../utils/format';

export default function DashboardPage() {
  const { documents, activities, pendingReviewCount } = useApp();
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
        setError(err instanceof Error ? err.message : 'Unable to load dashboard analytics.');
      });
    return () => {
      active = false;
    };
  }, [documents]);

  const summary = overview?.summary ?? {
    total: documents.length,
    verified: documents.filter((d) => d.status === 'verified').length,
    pendingReview: documents.filter((d) => d.status === 'pending_review').length,
    failed: documents.filter((d) => d.status === 'failed').length,
    processing: documents.filter((d) => d.status === 'processing').length,
    successRate: 0,
  };
  const typeDistribution = [...(overview?.typeDistribution ?? [])].sort((a, b) => b.value - a.value);
  const totalTypesSum = typeDistribution.reduce((acc, t) => acc + t.value, 0);
  const daily = trends?.daily ?? [];
  const weeklyProcessedTotal = trends?.weeklyProcessedTotal ?? 0;
  const weeklyVerifiedTotal = trends?.weeklyVerifiedTotal ?? 0;
  const weeklyPassRate =
    weeklyProcessedTotal > 0 ? (weeklyVerifiedTotal / weeklyProcessedTotal) * 100 : 0;
  const avgDaily = daily.length > 0 ? (weeklyProcessedTotal / daily.length).toFixed(1) : '0';

  return (
    <div className="min-w-0">
      {/* Editorial Header Band */}
      <header className="flex flex-col justify-between gap-4 px-5 pb-5 pt-6 sm:flex-row sm:items-end sm:px-7">
        <div>
          <h2 className="page-heading">Workspace overview</h2>
          <p className="mt-1 text-[12.5px] text-zinc-500">
            {summary.total === 0
              ? 'No documents uploaded yet. Upload a file to begin extraction and verification.'
              : `${formatNumber(summary.total)} document${summary.total === 1 ? '' : 's'} tracked · ${
                  pendingReviewCount > 0
                    ? `${formatNumber(pendingReviewCount)} awaiting human verification.`
                    : 'Human verification queue is clear.'
                }`}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {pendingReviewCount > 0 && (
            <Link
              to="/review"
              className="inline-flex h-8 items-center gap-1.5 rounded-[4px] border border-amber-200 bg-amber-50 px-3 text-[12px] font-medium text-amber-800 transition-colors hover:bg-amber-100"
            >
              Review queue ({pendingReviewCount})
              <ArrowRight size={13} />
            </Link>
          )}
          <Link
            to="/upload"
            className="inline-flex h-8 items-center gap-1.5 rounded-[4px] border border-zinc-900 bg-zinc-900 px-3 text-[12px] font-medium text-white transition-colors hover:bg-zinc-800"
          >
            <UploadCloud size={13.5} />
            Upload documents
          </Link>
        </div>
      </header>

      {error && (
        <div className="mx-5 mb-4 rounded-[4px] border border-red-200 bg-red-50 px-3.5 py-2 text-[12px] text-red-800 sm:mx-7">
          {error}
        </div>
      )}

      {/* Open Hairline Metric Ledger */}
      <section
        className="grid grid-cols-1 divide-y divide-zinc-200 border-y border-zinc-200 sm:grid-cols-2 sm:divide-x sm:divide-y-0 xl:grid-cols-4"
        aria-label="Key metrics"
      >
        <StatCard
          label="Total documents"
          value={formatNumber(summary.total)}
          icon={FileStack}
          indicatorTone="blue"
          change={summary.total > 0 ? `+${formatNumber(weeklyProcessedTotal)} 7d` : undefined}
          trend="flat"
          trendTone="neutral"
          comparison=""
          footnote={
            summary.processing > 0
              ? `${formatNumber(summary.processing)} currently processing`
              : summary.total === 0
                ? 'Ready for first upload'
                : 'Active workspace records'
          }
        />
        <StatCard
          label="Verified"
          value={formatNumber(summary.verified)}
          icon={ShieldCheck}
          indicatorTone="green"
          change={`${summary.successRate.toFixed(1)}%`}
          trend="flat"
          trendTone={summary.successRate >= 80 ? 'positive' : 'neutral'}
          comparison="pass rate"
          footnote={
            summary.total === 0
              ? 'No completed runs yet'
              : `${summary.verified} finalized successfully`
          }
        />
        <StatCard
          label="Pending review"
          value={formatNumber(summary.pendingReview)}
          icon={Timer}
          indicatorTone="amber"
          change={summary.pendingReview > 0 ? 'Attention' : 'Clear'}
          trend="flat"
          trendTone={summary.pendingReview > 0 ? 'neutral' : 'positive'}
          comparison=""
          footnote={
            summary.pendingReview > 0
              ? 'Requires reviewer decision'
              : 'No items awaiting review'
          }
        />
        <StatCard
          label="Failed validations"
          value={formatNumber(summary.failed)}
          icon={ShieldAlert}
          indicatorTone="red"
          change={summary.failed > 0 ? 'Action needed' : 'None'}
          trend="flat"
          trendTone={summary.failed > 0 ? 'negative' : 'positive'}
          comparison=""
          footnote={
            summary.failed > 0
              ? 'Inspect errors in Pipeline'
              : 'No failed documents'
          }
        />
      </section>

      {/* Main Asymmetric Split */}
      <div className="grid grid-cols-1 xl:grid-cols-12">
        {/* Left: Primary Ledger + Volume Chart */}
        <div className="min-w-0 divide-y divide-zinc-200 xl:col-span-8">
          <RecentDocuments documents={documents} />

          <section className="px-5 py-6 sm:px-7" aria-label="Document processing volume">
            <header className="mb-4 flex flex-wrap items-end justify-between gap-2">
              <div>
                <h2 className="section-heading">Daily document volume</h2>
                <p className="mt-0.5 text-[11.5px] text-zinc-500">
                  Last 7 days · {formatNumber(weeklyProcessedTotal)} processed · avg {avgDaily}/day
                </p>
              </div>
              <Link
                to="/analytics"
                className="inline-flex items-center gap-1 text-[11.5px] font-medium text-zinc-600 hover:text-zinc-950"
              >
                Full analytics
                <ArrowRight size={11} />
              </Link>
            </header>
            <ProcessingTrendChart data={daily} />
          </section>
        </div>

        {/* Right: Audit Rail + Verification Outcomes + Document Mix */}
        <aside className="min-w-0 divide-y divide-zinc-200 border-t border-zinc-200 xl:col-span-4 xl:border-l xl:border-t-0">
          <ProcessingActivity activities={activities} />

          <section className="px-5 py-5 sm:px-6" aria-label="Verification outcomes">
            <header className="mb-3">
              <h2 className="section-heading">Verification outcomes</h2>
              <p className="mt-0.5 text-[11.5px] text-zinc-500">
                {weeklyProcessedTotal > 0
                  ? `${weeklyPassRate.toFixed(1)}% verified over the last 7 days`
                  : 'No processed runs this week'}
              </p>
            </header>
            <VerificationChart data={daily} />
          </section>

          <section className="px-5 py-5 sm:px-6" aria-label="Document types">
            <header className="mb-3.5 flex items-baseline justify-between gap-2">
              <h2 className="section-heading">Document mix</h2>
              <span className="font-mono text-[11px] text-zinc-400">
                {formatNumber(summary.total)} total
              </span>
            </header>
            {typeDistribution.length === 0 ? (
              <p className="py-4 text-[12px] text-zinc-400">No categorized documents yet.</p>
            ) : (
              <ul className="space-y-2.5">
                {typeDistribution.slice(0, 6).map((item) => {
                  const pct = totalTypesSum > 0 ? (item.value / totalTypesSum) * 100 : 0;
                  return (
                    <li key={item.name}>
                      <div className="mb-1 flex items-baseline justify-between gap-2 text-[12px]">
                        <span className="truncate font-medium text-zinc-700">{item.name}</span>
                        <span className="shrink-0 font-mono text-[11px] text-zinc-500 tabular-nums">
                          {item.value} · {pct.toFixed(0)}%
                        </span>
                      </div>
                      <div className="h-[5px] w-full overflow-hidden rounded-[2px] bg-zinc-100">
                        <div
                          className="h-full rounded-[2px] bg-zinc-800"
                          style={{ width: `${Math.max(2, pct)}%` }}
                        />
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </aside>
      </div>
    </div>
  );
}
