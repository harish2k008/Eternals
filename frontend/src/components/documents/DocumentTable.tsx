import { Link } from 'react-router-dom';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ClipboardCheck,
  Eye,
  Info,
  Trash2,
} from 'lucide-react';
import type {
  DocumentItem,
  DocumentSortKey,
  SortDirection,
} from '../../types';
import { cn } from '../../utils/cn';
import { formatBytes, formatShortDate } from '../../utils/format';
import { documentTypeTone } from '../../utils/status';
import { StatusBadge, VerificationBadge } from '../common/Badge';
import { DocumentTypeIcon } from '../common/DocumentTypeIcon';

interface DocumentTableProps {
  documents: DocumentItem[];
  sortKey: DocumentSortKey;
  sortDir: SortDirection;
  onSort: (key: DocumentSortKey) => void;
  onPreview: (doc: DocumentItem) => void;
  onDetails: (doc: DocumentItem) => void;
  onDelete?: (doc: DocumentItem) => void;
  selectedIds?: Set<string>;
  onToggleSelect?: (docId: string) => void;
  onToggleSelectAll?: () => void;
}

const sortableColumns: Array<{ key: DocumentSortKey; label: string }> = [
  { key: 'name', label: 'Document name' },
  { key: 'type', label: 'Document type' },
  { key: 'uploadedAt', label: 'Upload date' },
  { key: 'sizeBytes', label: 'File size' },
  { key: 'status', label: 'Processing status' },
  { key: 'verification', label: 'Verification status' },
];

const iconButtonClass =
  'inline-flex h-7 w-7 items-center justify-center rounded-md border border-slate-200 bg-white text-slate-500 shadow-[0_1px_2px_rgba(15,23,42,0.03)] transition hover:border-slate-300 hover:bg-slate-50 hover:text-slate-800';

export function DocumentTable({
  documents,
  sortKey,
  sortDir,
  onSort,
  onPreview,
  onDetails,
  onDelete,
  selectedIds,
  onToggleSelect,
  onToggleSelectAll,
}: DocumentTableProps) {
  const selectable = Boolean(selectedIds && onToggleSelect && onToggleSelectAll);
  const allSelected =
    selectable && documents.length > 0 && documents.every((doc) => selectedIds!.has(doc.id));

  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[980px] border-collapse text-left">
        <thead>
          <tr className="border-b border-slate-200 bg-slate-50/70">
            {selectable && (
              <th scope="col" className="w-10 px-4 py-2.5">
                <input
                  type="checkbox"
                  checked={allSelected}
                  onChange={onToggleSelectAll}
                  aria-label="Select all documents on page"
                  className="h-3.5 w-3.5 rounded border-slate-300 text-blue-600"
                />
              </th>
            )}
            {sortableColumns.map((column) => {
              const active = sortKey === column.key;
              const SortIcon = !active ? ArrowUpDown : sortDir === 'asc' ? ArrowUp : ArrowDown;
              return (
                <th
                  key={column.key}
                  scope="col"
                  className="px-4 py-2.5 text-left text-[10.5px] font-semibold uppercase tracking-[0.06em] text-slate-500"
                  aria-sort={active ? (sortDir === 'asc' ? 'ascending' : 'descending') : 'none'}
                >
                  <button
                    type="button"
                    onClick={() => onSort(column.key)}
                    className={cn(
                      'group inline-flex items-center gap-1.5 rounded px-0.5 py-0.5 uppercase tracking-[0.06em] transition hover:text-slate-800',
                      active ? 'text-slate-800' : 'text-slate-500',
                    )}
                  >
                    {column.label}
                    <SortIcon
                      size={12}
                      strokeWidth={2.2}
                      className={cn(
                        'transition',
                        active ? 'text-blue-600' : 'text-slate-300 group-hover:text-slate-500',
                      )}
                    />
                  </button>
                </th>
              );
            })}
            <th
              scope="col"
              className="px-4 py-2.5 text-right text-[10.5px] font-semibold uppercase tracking-[0.06em] text-slate-500"
            >
              Actions
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {documents.map((doc) => {
            const tone = documentTypeTone[doc.type] ?? documentTypeTone.Other;
            return (
              <tr key={doc.id} className="group transition-colors hover:bg-slate-50/70">
                {selectable && (
                  <td className="px-4 py-2.5">
                    <input
                      type="checkbox"
                      checked={selectedIds!.has(doc.id)}
                      onChange={() => onToggleSelect!(doc.id)}
                      aria-label={`Select ${doc.name}`}
                      className="h-3.5 w-3.5 rounded border-slate-300 text-blue-600"
                    />
                  </td>
                )}
                <td className="px-4 py-2.5">
                  <div className="flex items-center gap-2.5">
                    <DocumentTypeIcon type={doc.type} size="sm" />
                    <div className="min-w-0">
                      <button
                        type="button"
                        onClick={() => onDetails(doc)}
                        className="block max-w-[230px] truncate text-left text-[12.5px] font-semibold text-slate-800 transition hover:text-blue-700"
                        title={doc.name}
                      >
                        {doc.name}
                      </button>
                      <p className="mt-0.5 truncate text-[10.5px] text-slate-400">
                        {doc.vendor ?? doc.documentNumber ?? doc.id.slice(0, 8)}
                      </p>
                    </div>
                  </div>
                </td>
                <td className="px-4 py-2.5">
                  <span className="inline-flex items-center gap-1.5 text-[12px] text-slate-600">
                    <span
                      className="h-1.5 w-1.5 rounded-full"
                      style={{ backgroundColor: tone.hex }}
                    />
                    {doc.type}
                    {doc.classificationNeedsReview && (
                      <span
                        className="rounded border border-amber-200 bg-amber-50 px-1 py-0.5 text-[9.5px] font-semibold text-amber-700"
                        title="Document category needs confirmation"
                      >
                        Confirm
                      </span>
                    )}
                  </span>
                </td>
                <td className="whitespace-nowrap px-4 py-2.5 text-[12px] text-slate-500">
                  {formatShortDate(doc.uploadedAt)}
                </td>
                <td className="whitespace-nowrap px-4 py-2.5 text-[12px] tabular-nums text-slate-500">
                  {formatBytes(doc.sizeBytes)}
                  <span className="ml-1 text-slate-300">·</span>
                  <span className="ml-1 text-[10.5px] text-slate-400">
                    {doc.pages} {doc.pages === 1 ? 'pg' : 'pgs'}
                  </span>
                </td>
                <td className="whitespace-nowrap px-4 py-2.5">
                  <StatusBadge status={doc.status} />
                </td>
                <td className="whitespace-nowrap px-4 py-2.5">
                  <VerificationBadge status={doc.verification} />
                </td>
                <td className="whitespace-nowrap px-4 py-2.5 text-right">
                  <div className="inline-flex items-center justify-end gap-1">
                    <button
                      type="button"
                      onClick={() => onPreview(doc)}
                      className={iconButtonClass}
                      aria-label={`Preview ${doc.name}`}
                      title="Preview document"
                    >
                      <Eye size={13} />
                    </button>
                    <button
                      type="button"
                      onClick={() => onDetails(doc)}
                      className={iconButtonClass}
                      aria-label={`View details for ${doc.name}`}
                      title="Document details"
                    >
                      <Info size={13} />
                    </button>
                    {doc.status === 'pending_review' && (
                      <Link
                        to={`/review?doc=${doc.id}`}
                        className="inline-flex h-7 items-center gap-1 rounded-md border border-blue-200 bg-blue-50 px-2 text-[10.5px] font-semibold text-blue-700 transition hover:border-blue-300 hover:bg-blue-100"
                        title="Open in Review Center"
                      >
                        <ClipboardCheck size={12} />
                        Review
                      </Link>
                    )}
                    {onDelete && (
                      <button
                        type="button"
                        onClick={() => onDelete(doc)}
                        className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-slate-200 bg-white text-slate-500 shadow-[0_1px_2px_rgba(15,23,42,0.03)] transition hover:border-red-200 hover:bg-red-50 hover:text-red-600"
                        aria-label={`Delete ${doc.name}`}
                        title="Delete document"
                      >
                        <Trash2 size={13} />
                      </button>
                    )}
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
