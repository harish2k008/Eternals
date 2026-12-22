import type { ReactNode } from 'react';
import { cn } from '../../utils/cn';

export interface CardProps {
  title?: ReactNode;
  subtitle?: ReactNode;
  actions?: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
  className?: string;
  headerClassName?: string;
  bodyClassName?: string;
  footerClassName?: string;
}

export function Card({
  title,
  subtitle,
  actions,
  footer,
  children,
  className,
  headerClassName,
  bodyClassName,
  footerClassName,
}: CardProps) {
  const hasHeader = Boolean(title || subtitle || actions);
  return (
    <section className={cn('card flex min-w-0 flex-col', className)}>
      {hasHeader && (
        <header
          className={cn(
            'flex items-start justify-between gap-3 border-b border-zinc-200/80 px-4 py-3',
            headerClassName,
          )}
        >
          <div className="min-w-0">
            {title && (
              <h2 className="text-[13px] font-semibold leading-snug tracking-[-0.015em] text-zinc-900">
                {title}
              </h2>
            )}
            {subtitle && (
              <p className="mt-0.5 text-[11.5px] leading-snug text-zinc-500">{subtitle}</p>
            )}
          </div>
          {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
        </header>
      )}
      <div className={cn('min-w-0 flex-1', bodyClassName ?? 'p-4')}>{children}</div>
      {footer && (
        <footer
          className={cn(
            'flex flex-wrap items-center justify-between gap-2 border-t border-zinc-200/80 bg-surface px-4 py-2 text-[11px] text-zinc-500',
            footerClassName,
          )}
        >
          {footer}
        </footer>
      )}
    </section>
  );
}
