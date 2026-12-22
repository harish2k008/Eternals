import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import type { ActivityEvent, ActivityKind } from '../../types';
import { formatRelativeTime } from '../../utils/format';

const dotByKind: Record<ActivityKind, string> = {
  upload: 'bg-zinc-400',
  classification: 'bg-zinc-600',
  ocr: 'bg-zinc-500',
  extraction: 'bg-zinc-700',
  duplicate: 'bg-amber-500',
  validation: 'bg-emerald-600',
  review: 'bg-amber-600',
};

export function ProcessingActivity({ activities }: { activities: ActivityEvent[] }) {
  const visible = activities.slice(0, 7);

  return (
    <section className="px-5 py-5 sm:px-6">
      <header className="flex items-end justify-between gap-2 pb-3.5">
        <div>
          <h2 className="section-heading">Audit feed</h2>
          <p className="mt-0.5 text-[11.5px] text-zinc-500">Latest workspace events</p>
        </div>
        <Link
          to="/pipeline"
          className="inline-flex shrink-0 items-center gap-1 text-[11.5px] font-medium text-zinc-600 hover:text-zinc-950"
        >
          Pipeline
          <ArrowRight size={11} />
        </Link>
      </header>

      {visible.length === 0 ? (
        <p className="border-t border-zinc-100 py-8 text-center text-[12px] text-zinc-500">
          Updates appear here once documents are uploaded.
        </p>
      ) : (
        <ol className="relative space-y-4 border-l border-zinc-200 pl-4">
          {visible.map((event) => {
            const dot = dotByKind[event.kind] ?? 'bg-zinc-400';
            return (
              <li key={event.id} className="relative">
                <span
                  aria-hidden="true"
                  className={`absolute -left-[20.5px] top-[5px] h-2 w-2 rounded-full ring-[3px] ring-white ${dot}`}
                />
                <div className="flex items-baseline justify-between gap-2">
                  <p className="truncate text-[12px] font-medium text-zinc-900">{event.title}</p>
                  <span className="shrink-0 font-mono text-[10px] text-zinc-400">
                    {formatRelativeTime(event.timestamp)}
                  </span>
                </div>
                <p className="mt-0.5 truncate text-[11.5px] text-zinc-600">{event.documentName}</p>
                <p className="mt-0.5 line-clamp-2 text-[11px] leading-snug text-zinc-400">
                  {event.detail}
                </p>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
