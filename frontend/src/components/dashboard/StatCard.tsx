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
  blue: 'bg-zinc-900',
  green: 'bg-emerald-600',
  amber: 'bg-amber-500',
  red: 'bg-red-600',
  slate: 'bg-zinc-400',
};

const trendTones = {
  positive: 'text-emerald-700',
  negative: 'text-red-700',
  neutral: 'text-zinc-500',
};

export function StatCard({
  label,
  value,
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
    <article className={cn('px-5 py-5 sm:px-6', className)}>
      <p className="flex items-center gap-2 text-[11.5px] font-medium text-zinc-500">
        <span className={cn('h-1.5 w-1.5 shrink-0 rounded-full', indicatorTones[indicatorTone])} />
        <span className="truncate">{label}</span>
      </p>
      <div className="mt-2 flex items-baseline gap-2.5">
        <p className="font-mono text-[26px] font-semibold leading-none tracking-[-0.03em] text-zinc-950 tabular-nums">
          {value}
        </p>
        {change && (
          <span className={cn('inline-flex items-center gap-0.5 text-[11.5px] font-medium', trendTones[trendTone])}>
            {trend !== 'flat' && <TrendIcon size={11} strokeWidth={2} />}
            {change}
          </span>
        )}
        {comparison && <span className="text-[11px] text-zinc-400">{comparison}</span>}
      </div>
      {footnote && <p className="mt-1.5 text-[11.5px] text-zinc-400">{footnote}</p>}
    </article>
  );
}
