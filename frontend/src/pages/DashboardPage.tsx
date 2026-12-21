import { useMemo } from 'react';
import {
  CalendarDays,
  FileStack,
  Layers,
  ShieldAlert,
  ShieldCheck,
  Timer,
} from 'lucide-react';
import { useApp } from '../hooks/useApp';
import { StatCard } from '../components/dashboard/StatCard';
import { RecentDocuments } from '../components/dashboard/RecentDocuments';
import { ProcessingActivity } from '../components/dashboard/ProcessingActivity';
import { Card } from '../components/common/Card';
import { ProcessingTrendChart } from '../components/charts/ProcessingTrendChart';
import { DocumentTypeChart } from '../components/charts/DocumentTypeChart';
import { VerificationChart } from '../components/charts/VerificationChart';
import {
  buildTypeDistribution,
  buildVerificationSummary,
  dashboardTrendData,
  weeklyProcessedTotal,
  weeklyVerifiedTotal,
} from '../data/analytics';
import { formatNumber } from '../utils/format';

export default function DashboardPage() {
  const { documents, activities } = useApp();

  const summary = useMemo(() => buildVerificationSummary(documents), [documents]);
  const typeDistribution = useMemo(() => buildTypeDistribution(documents), [documents]);
  const weeklyPassRate =
    weeklyProcessedTotal > 0 ? (weeklyVerifiedTotal / weeklyProcessedTotal) * 100 : 0;
  const topType = [...typeDistribution].sort((a, b) => b.value - a.value)[0];
  const avgDaily = Math.round(weeklyProcessedTotal / dashboardTrendData.length);

  return (
    <div className="space-y-3.5">
      <section className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 xl:grid-cols-4" aria-label="Key metrics">
        <StatCard
          label="Total Documents Processed"
          value={formatNumber(summary.total)}
          icon={FileStack}
          indicatorTone="blue"
          change="+8.4%"
          trend="up"
          trendTone="positive"
          comparison="vs last month"
          footnote={
            summary.processing > 0
              ? `${formatNumber(summary.processing)} document${summary.processing === 1 ? '' : 's'} in the pipeline now`
              : `All ${formatNumber(summary.total)} documents are in the demo workspace`
          }
        />
        <StatCard
          label="Successfully Verified"
          value={formatNumber(summary.verified)}
          icon={ShieldCheck}
          indicatorTone="green"
          change="+5.2%"
          trend="up"
          trendTone="positive"
          comparison="vs last month"
          footnote={`${summary.successRate.toFixed(1)}% success rate on completed runs`}
        />
        <StatCard
          label="Pending Review"
          value={formatNumber(summary.pendingReview)}
          icon={Timer}
          indicatorTone="amber"
          change="-4.6%"
          trend="down"
          trendTone="positive"
          comparison="vs last week"
          footnote="Backlog is shrinking · review queue active"
        />
        <StatCard
          label="Failed Validations"
          value={formatNumber(summary.failed)}
          icon={ShieldAlert}
          indicatorTone="red"
          change="+1.8%"
          trend="up"
          trendTone="negative"
          comparison="vs last week"
          footnote="Most failures: GSTIN and total mismatch"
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
          <ProcessingTrendChart />
        </Card>

        <Card
          title="Document Type Distribution"
          subtitle="Share of all processed documents"
          footer={
            <>
              <span className="inline-flex items-center gap-1.5">
                <Layers size={13} className="text-slate-400" />
                {topType ? `${topType.name}s lead with ${topType.value} documents` : 'No documents yet'}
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
                {weeklyPassRate.toFixed(1)}% of processed documents verified this week
              </span>
            </>
          }
        >
          <VerificationChart />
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
