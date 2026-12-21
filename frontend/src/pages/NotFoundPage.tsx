import { Link } from 'react-router-dom';
import { ArrowLeft, FileSearch, LayoutDashboard } from 'lucide-react';
import { Card } from '../components/common/Card';

export default function NotFoundPage() {
  return (
    <Card bodyClassName="px-6 py-14">
      <div className="mx-auto flex max-w-md flex-col items-center text-center">
        <span className="flex h-12 w-12 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-slate-400">
          <FileSearch size={22} />
        </span>
        <p className="mt-4 text-[11px] font-semibold uppercase tracking-[0.12em] text-blue-600">
          Error 404
        </p>
        <h2 className="mt-1.5 text-[20px] font-bold tracking-[-0.025em] text-slate-900">
          This page does not exist
        </h2>
        <p className="mt-2 text-[12.5px] leading-relaxed text-slate-500">
          The link may be outdated, or the page may have moved. Use the navigation to return to a
          workspace view.
        </p>
        <div className="mt-5 flex flex-wrap justify-center gap-2">
          <Link
            to="/"
            className="inline-flex h-9 items-center gap-1.5 rounded-md bg-ink px-4 text-[12.5px] font-semibold text-white shadow-sm transition hover:bg-slate-800"
          >
            <LayoutDashboard size={14} />
            Back to dashboard
          </Link>
          <Link
            to="/documents"
            className="inline-flex h-9 items-center gap-1.5 rounded-md border border-slate-200 bg-white px-4 text-[12.5px] font-semibold text-slate-700 shadow-[0_1px_2px_rgba(15,23,42,0.03)] transition hover:bg-slate-50"
          >
            <ArrowLeft size={14} />
            Open documents
          </Link>
        </div>
      </div>
    </Card>
  );
}
