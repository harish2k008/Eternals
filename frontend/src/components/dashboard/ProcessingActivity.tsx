import { Link } from 'react-router-dom';
import {
  ArrowRight,
  CheckCircle2,
  Copy,
  ScanText,
  ShieldCheck,
  UploadCloud,
} from 'lucide-react';
import type { ActivityEvent, ActivityKind } from '../../types';
import { formatRelativeTime } from '../../utils/format';
import { activityKindTone } from '../../utils/status';
import { Card } from '../common/Card';

const activityIcons: Record<ActivityKind, typeof UploadCloud> = {
  upload: UploadCloud,
  classification: CheckCircle2,
  ocr: ScanText,
  extraction: CheckCircle2,
  duplicate: Copy,
  validation: ShieldCheck,
  review: ShieldCheck,
};

export function ProcessingActivity({ activities }: { activities: ActivityEvent[] }) {
  const visible = activities.slice(0, 6);

  return (
    <Card
      title="Processing Activity"
      subtitle="Recent processing events"
      actions={
        <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">
          <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
          Live
        </span>
      }
      bodyClassName="px-4 pb-2 pt-2"
      footer={
        <Link
          to="/pipeline"
          className="inline-flex items-center gap-1 font-semibold text-blue-700 hover:text-blue-800"
        >
          View processing pipeline
          <ArrowRight size={12} />
        </Link>
      }
    >
      {visible.length === 0 ? (
        <div className="py-10 text-center">
          <p className="text-[12.5px] font-semibold text-slate-700">No activity yet</p>
          <p className="mt-1 text-[11.5px] text-slate-500">
            Processing events will appear here after you upload a document.
          </p>
        </div>
      ) : (
        <ul className="divide-y divide-slate-100">
          {visible.map((event) => {
            const Icon = activityIcons[event.kind] ?? CheckCircle2;
            const tone = activityKindTone[event.kind] ?? activityKindTone.validation;
            return (
              <li key={event.id} className="flex gap-2.5 py-2.5 first:pt-1.5 last:pb-1.5">
                <span
                  className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-md border ${tone.tile} ${tone.iconColor}`}
                >
                  <Icon size={15} />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline justify-between gap-2">
                    <p className="truncate text-[12px] font-semibold text-slate-800">{event.title}</p>
                    <span className="shrink-0 text-[10px] text-slate-400">
                      {formatRelativeTime(event.timestamp)}
                    </span>
                  </div>
                  <p className="mt-0.5 truncate text-[11px] font-medium text-slate-500">
                    {event.documentName}
                  </p>
                  <p className="mt-0.5 line-clamp-2 text-[10.5px] leading-snug text-slate-400">
                    {event.detail}
                  </p>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}
