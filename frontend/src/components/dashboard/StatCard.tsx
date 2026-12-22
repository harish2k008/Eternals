import type { LucideIcon } from 'lucide-react';
import { TrendingDown, TrendingUp } from 'lucide-react';
import { cn } from '../../utils/cn';

export interface StatCardProps {
  label: string;
  value: string;
  icon: LucideIcon;
  indicatorTone: 'blue' | 'green' | 'amber' | 'red' | 'slate';
  change?: string;
  trend?: 'up' | 'down' | 'flat';
  trendTone?: 'positive' | 'negative' | 'neutral';
  comparison?: string;
  footnote?: string;
  className?: string;
}

const indicatorTones = {
  blue: 'bg-blue-500',
  green: 'bg-emerald-500',
  amber: 'bg-amber-500',
  red: 'bg-red-500',
  slate: 'bg-slate-400',
};

const trendTones = {
  positive: 'text-emerald-600',
  negative: 'text-red-600',
  neutral: 'text-slate-500',
};

export function StatCard({
  label,
  value,
  icon: Icon,
  indicatorTone,
  change,
  trend = 'up',
  trendTone = 'positive',
  comparison = 'vs last month',
  footnote,
  className,
}: StatCardProps) {
  const TrendIcon = trend === 'down' ? TrendingDown : TrendingUp;
  return (
    <article className={cn('card p-4', className)}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="flex items-start gap-1.5 text-[10px] font-semibold uppercase leading-tight tracking-[0.035em] text-slate-500">
            <span className={cn('mt-[3px] h-1.5 w-1.5 shrink-0 rounded-full', indicatorTones[indicatorTone])} />
            <span>{label}</span>
          </p>
          <p className="mt-1.5 text-[26px] font-bold leading-none tracking-[-0.03em] text-slate-900 tabular-nums">
            {value}
          </p>
        </div>
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-ink text-white shadow-sm shadow-slate-900/15">
          <Icon size={17} strokeWidth={2} />
        </span>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px]">
        {change && (
          <span className={cn('inline-flex items-center gap-0.5 font-semibold', trendTones[trendTone])}>
            {trend !== 'flat' && <TrendIcon size={12} strokeWidth={2.4} />}
            {change}
          </span>
        )}
        <span className="text-slate-500">{comparison}</span>
      </div>
      {footnote && <p className="mt-1 text-[10.5px] text-slate-400">{footnote}</p>}
    </article>
  );
}
