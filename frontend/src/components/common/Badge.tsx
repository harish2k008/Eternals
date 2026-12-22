import type { ReactNode } from 'react';
import type { ExtractionFieldStatus, ProcessingStatus, VerificationStatus } from '../../types';
import { cn } from '../../utils/cn';
import {
  extractionStatusMeta,
  processingStatusMeta,
  verificationStatusMeta,
} from '../../utils/status';

export function Badge({
  children,
  className,
  dotClassName,
}: {
  children: ReactNode;
  className?: string;
  dotClassName?: string;
}) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 whitespace-nowrap rounded-[3px] border px-1.5 py-[1px] text-[10.5px] font-medium leading-[16px]',
        className ?? 'border-zinc-200 bg-surface text-zinc-600',
      )}
    >
      {dotClassName && <span className={cn('h-1.5 w-1.5 rounded-full', dotClassName)} />}
      {children}
    </span>
  );
}

export function StatusBadge({ status }: { status: ProcessingStatus }) {
  const meta = processingStatusMeta[status];
  return (
    <Badge className={meta.className} dotClassName={cn(meta.dotClassName, status === 'processing' && 'animate-pulse')}>
      {meta.label}
    </Badge>
  );
}

export function VerificationBadge({ status }: { status: VerificationStatus }) {
  const meta = verificationStatusMeta[status];
  return (
    <Badge className={meta.className} dotClassName={meta.dotClassName}>
      {meta.label}
    </Badge>
  );
}

export function ExtractionBadge({ status }: { status: ExtractionFieldStatus }) {
  const meta = extractionStatusMeta[status];
  return <Badge className={meta.className}>{meta.label}</Badge>;
}
