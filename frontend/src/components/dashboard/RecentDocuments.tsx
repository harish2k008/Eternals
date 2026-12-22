import { Link } from 'react-router-dom';
import { ArrowRight, ArrowUpRight } from 'lucide-react';
import type { DocumentItem } from '../../types';
import { formatBytes, formatShortDate } from '../../utils/format';
import { deriveDocumentNextStep } from '../../utils/workflow';
import { Card } from '../common/Card';
import { DocumentTypeIcon } from '../common/DocumentTypeIcon';
import { StatusBadge } from '../common/Badge';

export function RecentDocuments({ documents }: { documents: DocumentItem[] }) {
  const recent = [...documents]
    .sort((a, b) => new Date(b.uploadedAt).getTime() - new Date(a.uploadedAt).getTime())
    .slice(0, 6);

  return (
    <Card
      title="Recent Documents"
      subtitle="Latest uploads and their next required action"
      actions={
        <Link
          to="/documents"
          className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11.5px] font-semibold text-blue-700 transition hover:bg-blue-50"
        >
          View all
          <ArrowUpRight size={13} />
        </Link>
      }
      bodyClassName="min-w-0"
      footer={
        <>
          <span>Showing up to 6 most recent documents</span>
          <Link
            to="/upload"
            className="inline-flex items-center gap-1 font-semibold text-blue-700 hover:text-blue-800"
          >
            Upload documents
            <ArrowUpRight size={12} />
          </Link>
        </>
      }
    >
      {recent.length === 0 ? (
        <div className="px-4 py-10 text-center">
          <p className="text-[12.5px] font-semibold text-slate-700">No documents yet</p>
          <p className="mt-1 text-[11.5px] text-slate-500">
            Upload your first PDF, DOCX, or image to get started.
          </p>
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[660px] border-collapse text-left">
            <thead>
              <tr className="border-y border-slate-100 bg-slate-50/60">
                <th className="table-th pl-4">Document</th>
                <th className="table-th">Type</th>
                <th className="table-th">Uploaded</th>
                <th className="table-th">Status</th>
                <th className="table-th pr-4 text-right">Next Step</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {recent.map((doc) => {
                const next = deriveDocumentNextStep(doc);
                const actionTo = next.primaryAction.to ?? `/pipeline?doc=${doc.id}`;
                return (
                  <tr key={doc.id} className="group transition-colors hover:bg-slate-50/70">
                    <td className="py-2.5 pl-4 pr-4">
                      <div className="flex items-center gap-2.5">
                        <DocumentTypeIcon type={doc.type} size="sm" />
                        <div className="min-w-0">
                          <Link
                            to={`/pipeline?doc=${doc.id}`}
                            className="block max-w-[220px] truncate text-[12.5px] font-semibold text-slate-800 transition group-hover:text-blue-700"
                          >
                            {doc.name}
                          </Link>
                          <p className="mt-0.5 text-[10.5px] text-slate-400">
                            {formatBytes(doc.sizeBytes)} · {doc.pages} {doc.pages === 1 ? 'page' : 'pages'}
                          </p>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-2.5 text-[12px] text-slate-500">{doc.type}</td>
                    <td className="whitespace-nowrap px-4 py-2.5 text-[12px] text-slate-500">
                      {formatShortDate(doc.uploadedAt)}
                    </td>
                    <td className="px-4 py-2.5">
                      <StatusBadge status={doc.status} />
                    </td>
                    <td className="py-2.5 pl-4 pr-4 text-right">
                      <Link
                        to={actionTo}
                        className="inline-flex h-7 items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 text-[11px] font-semibold text-slate-700 transition hover:border-slate-300 hover:bg-slate-50 hover:text-slate-900"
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
    </Card>
  );
}
