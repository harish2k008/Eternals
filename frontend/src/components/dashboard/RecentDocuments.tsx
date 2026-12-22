import { Link } from 'react-router-dom';
import { ArrowRight, ArrowUpRight } from 'lucide-react';
import type { DocumentItem } from '../../types';
import { formatBytes, formatShortDate } from '../../utils/format';
import { deriveDocumentNextStep } from '../../utils/workflow';
import { StatusBadge } from '../common/Badge';

export function RecentDocuments({ documents }: { documents: DocumentItem[] }) {
  const recent = [...documents]
    .sort((a, b) => new Date(b.uploadedAt).getTime() - new Date(a.uploadedAt).getTime())
    .slice(0, 7);

  return (
    <section className="min-w-0">
      <header className="flex items-end justify-between gap-3 px-5 pb-3 pt-5 sm:px-7">
        <div>
          <h2 className="section-heading">Recent documents</h2>
          <p className="mt-0.5 text-[11.5px] text-zinc-500">
            Latest uploads and their next required workflow step
          </p>
        </div>
        <Link
          to="/documents"
          className="inline-flex shrink-0 items-center gap-1 text-[12px] font-medium text-zinc-600 transition-colors hover:text-zinc-950"
        >
          View all
          <ArrowUpRight size={13} />
        </Link>
      </header>

      {recent.length === 0 ? (
        <div className="border-t border-zinc-100 px-5 py-12 text-center sm:px-7">
          <p className="text-[13px] font-medium text-zinc-800">No documents yet</p>
          <p className="mt-1 text-[12px] text-zinc-500">
            Upload your first PDF, DOCX, or image to start extraction and verification.
          </p>
        </div>
      ) : (
        <div className="overflow-x-auto border-t border-zinc-200/80">
          <table className="w-full min-w-[640px] border-collapse text-left">
            <thead>
              <tr className="border-b border-zinc-200/80 bg-surface">
                <th className="py-2 pl-5 pr-4 text-[11px] font-medium text-zinc-500 sm:pl-7">Document</th>
                <th className="px-3 py-2 text-[11px] font-medium text-zinc-500">Type</th>
                <th className="px-3 py-2 text-[11px] font-medium text-zinc-500">Uploaded</th>
                <th className="px-3 py-2 text-[11px] font-medium text-zinc-500">Status</th>
                <th className="py-2 pl-3 pr-5 text-right text-[11px] font-medium text-zinc-500 sm:pr-7">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100">
              {recent.map((doc) => {
                const next = deriveDocumentNextStep(doc);
                const actionTo = next.primaryAction.to ?? `/pipeline?doc=${doc.id}`;
                return (
                  <tr key={doc.id} className="group transition-colors hover:bg-surface/80">
                    <td className="py-3 pl-5 pr-4 sm:pl-7">
                      <Link
                        to={`/pipeline?doc=${doc.id}`}
                        className="block max-w-[260px] truncate text-[12.5px] font-medium text-zinc-900 group-hover:underline"
                      >
                        {doc.name}
                      </Link>
                      <p className="mt-0.5 font-mono text-[10.5px] text-zinc-400">
                        {formatBytes(doc.sizeBytes)} · {doc.pages} {doc.pages === 1 ? 'pg' : 'pgs'}
                      </p>
                    </td>
                    <td className="px-3 py-3 text-[12px] text-zinc-600">{doc.type}</td>
                    <td className="whitespace-nowrap px-3 py-3 font-mono text-[11.5px] text-zinc-500">
                      {formatShortDate(doc.uploadedAt)}
                    </td>
                    <td className="px-3 py-3">
                      <StatusBadge status={doc.status} />
                    </td>
                    <td className="py-3 pl-3 pr-5 text-right sm:pr-7">
                      <Link
                        to={actionTo}
                        className="inline-flex h-7 items-center gap-1 rounded-[4px] border border-zinc-200 bg-white px-2.5 text-[11px] font-medium text-zinc-700 transition-colors hover:border-zinc-400 hover:text-zinc-950"
                      >
                        {next.primaryAction.label}
                        <ArrowRight size={11} />
                      </Link>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
