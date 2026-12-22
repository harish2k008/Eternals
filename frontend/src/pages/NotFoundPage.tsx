import { Link } from 'react-router-dom';
import { ArrowLeft, FileSearch, LayoutDashboard } from 'lucide-react';
import { Card } from '../components/common/Card';

export default function NotFoundPage() {
  return (
    <Card bodyClassName="px-6 py-14">
      <div className="mx-auto flex max-w-md flex-col items-center text-center">
        <span className="flex h-10 w-10 items-center justify-center rounded-md border border-slate-200 bg-slate-50 text-slate-400">
          <FileSearch size={18} strokeWidth={1.75} />
        </span>
        <p className="mt-4 text-[11px] font-medium uppercase tracking-[0.08em] text-slate-500">
          Error 404
        </p>
        <h2 className="mt-1 text-[18px] font-semibold tracking-[-0.02em] text-slate-900">
          This page does not exist
        </h2>
        <p className="mt-1.5 text-[12.5px] leading-relaxed text-slate-500">
          The link may be outdated, or the page may have moved. Use the navigation to return to a
          workspace view.
        </p>
        <div className="mt-5 flex flex-wrap justify-center gap-2">
          <Link
            to="/"
            className="inline-flex h-8 items-center gap-1.5 rounded border border-ink bg-ink px-3.5 text-[12px] font-medium text-white transition-colors hover:bg-slate-800"
          >
            <LayoutDashboard size={13.5} />
            Back to dashboard
          </Link>
          <Link
            to="/documents"
            className="inline-flex h-8 items-center gap-1.5 rounded border border-slate-200 bg-white px-3.5 text-[12px] font-medium text-slate-700 transition-colors hover:bg-slate-50"
          >
            <ArrowLeft size={14} />
            Open documents
          </Link>
        </div>
      </div>
    </Card>
  );
}
