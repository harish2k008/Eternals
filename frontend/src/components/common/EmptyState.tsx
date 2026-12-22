import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '../../utils/cn';

export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
  className,
}: {
  icon: LucideIcon;
  title: string;
  description: string;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('flex flex-col items-center justify-center px-6 py-10 text-center', className)}>
      <span className="flex h-11 w-11 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-slate-400">
        <Icon size={20} />
      </span>
      <h3 className="mt-3 text-[13px] font-semibold text-slate-800">{title}</h3>
      <p className="mt-1 max-w-sm text-[12px] leading-relaxed text-slate-500">{description}</p>
      {action && <div className="mt-3.5">{action}</div>}
    </div>
  );
}
