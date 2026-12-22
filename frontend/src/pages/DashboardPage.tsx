import { useEffect, useState } from 'react';
import {
  CalendarDays,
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
import { RecentDocuments } from '../components/dashboard/RecentDocuments';
import { ProcessingActivity } from '../components/dashboard/ProcessingActivity';
import { Card } from '../components/common/Card';
import { ProcessingTrendChart } from '../components/charts/ProcessingTrendChart';
import { DocumentTypeChart } from '../components/charts/DocumentTypeChart';
import { VerificationChart } from '../components/charts/VerificationChart';
import { formatNumber } from '../utils/format';

export default function DashboardPage() {
  const { documents, activities } = useApp();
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
  const typeDistribution = overview?.typeDistribution ?? [];
  const daily = trends?.daily ?? [];
  const weeklyProcessedTotal = trends?.weeklyProcessedTotal ?? 0;
  const weeklyVerifiedTotal = trends?.weeklyVerifiedTotal ?? 0;
  const weeklyPassRate =
    weeklyProcessedTotal > 0 ? (weeklyVerifiedTotal / weeklyProcessedTotal) * 100 : 0;
  const topType = [...typeDistribution].sort((a, b) => b.value - a.value)[0];
  const avgDaily = daily.length > 0 ? (weeklyProcessedTotal / daily.length).toFixed(1) : '0';

  return (
    <div className="space-y-3.5">
      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-[12px] text-red-700">
          {error}
        </div>
      )}
      <section className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 xl:grid-cols-4" aria-label="Key metrics">
        <StatCard
          label="Total Documents Processed"
          value={formatNumber(summary.total)}
          icon={FileStack}
          indicatorTone="blue"
          change={summary.total > 0 ? `${formatNumber(weeklyProcessedTotal)} this week` : 'No uploads yet'}
          trend="up"
          trendTone="neutral"
          comparison=""
          footnote={
            summary.processing > 0
              ? `${formatNumber(summary.processing)} document${summary.processing === 1 ? '' : 's'} currently processing`
              : summary.total === 0
                ? 'Upload your first document to begin'
                : `${formatNumber(summary.total)} document${summary.total === 1 ? '' : 's'} in your workspace`
          }
        />
        <StatCard
          label="Successfully Verified"
          value={formatNumber(summary.verified)}
          icon={ShieldCheck}
          indicatorTone="green"
          change={`${summary.successRate.toFixed(1)}%`}
          trend="up"
          trendTone={summary.successRate >= 80 ? 'positive' : 'neutral'}
          comparison="success rate"
          footnote={
            summary.total === 0
              ? 'No completed runs yet'
              : `${summary.verified} verified on completed runs`
          }
        />
        <StatCard
          label="Pending Review"
          value={formatNumber(summary.pendingReview)}
          icon={Timer}
          indicatorTone="amber"
          change={summary.pendingReview > 0 ? 'Action needed' : 'Clear'}
          trend={summary.pendingReview > 0 ? 'up' : 'down'}
          trendTone={summary.pendingReview > 0 ? 'neutral' : 'positive'}
          comparison=""
          footnote={
            summary.pendingReview > 0
              ? 'Documents waiting for reviewer confirmation'
              : 'Review queue is clear'
          }
        />
        <StatCard
          label="Failed Validations"
          value={formatNumber(summary.failed)}
          icon={ShieldAlert}
          indicatorTone="red"
          change={summary.failed > 0 ? 'Needs attention' : 'None'}
          trend={summary.failed > 0 ? 'up' : 'down'}
          trendTone={summary.failed > 0 ? 'negative' : 'positive'}
          comparison=""
          footnote={
            summary.failed > 0
              ? 'Open failed documents to inspect errors or retry'
              : 'No failed documents'
          }
        />
      </section>

      <section className="grid grid-cols-1 gap-3.5 lg:grid-cols-2 xl:grid-cols-3" aria-label="Analytics charts">
        <Card
          title="Document Processing Trends"
          subtitle="Daily document volume · last 7 days"
          footer={
            <>
              <span className="inline-flex items-center gap-1.5">
                <CalendarDays size={13} className="text-slate-400" />
                {formatNumber(weeklyProcessedTotal)} documents processed this week
              </span>
              <span className="font-medium text-slate-400">avg {avgDaily}/day</span>
            </>
          }
        >
          <ProcessingTrendChart data={daily} />
        </Card>

        <Card
          title="Document Type Distribution"
          subtitle="Share of all documents in your workspace"
          footer={
            <>
              <span className="inline-flex items-center gap-1.5">
                <Layers size={13} className="text-slate-400" />
                {topType ? `${topType.name} leads with ${topType.value}` : 'No documents yet'}
              </span>
              <span className="font-medium text-slate-400">{formatNumber(summary.total)} total</span>
            </>
          }
        >
          <DocumentTypeChart data={typeDistribution} />
        </Card>

        <Card
          title="Verification Statistics"
          subtitle="Successful, flagged and failed validations"
          footer={
            <>
              <span className="inline-flex items-center gap-1.5">
                <ShieldCheck size={13} className="text-emerald-500" />
                {weeklyProcessedTotal > 0
                  ? `${weeklyPassRate.toFixed(1)}% verified this week`
                  : 'No processed documents this week'}
              </span>
            </>
          }
        >
          <VerificationChart data={daily} />
        </Card>
      </section>

      <section className="grid grid-cols-1 gap-3.5 xl:grid-cols-12" aria-label="Recent activity">
        <div className="min-w-0 xl:col-span-8">
          <RecentDocuments documents={documents} />
        </div>
        <div className="min-w-0 xl:col-span-4">
          <ProcessingActivity activities={activities} />
        </div>
      </section>
    </div>
  );
}
