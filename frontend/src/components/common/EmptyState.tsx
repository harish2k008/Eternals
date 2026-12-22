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
    <div className={cn('flex flex-col items-center justify-center px-6 py-12 text-center', className)}>
      <span className="flex h-10 w-10 items-center justify-center rounded-[5px] border border-zinc-200 bg-surface text-zinc-400">
        <Icon size={18} strokeWidth={1.6} />
      </span>
      <h3 className="mt-3.5 text-[13.5px] font-semibold tracking-[-0.01em] text-zinc-900">{title}</h3>
      <p className="mt-1 max-w-sm text-[12.5px] leading-relaxed text-zinc-500">{description}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}
