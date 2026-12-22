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
  'inline-flex h-7 w-7 items-center justify-center rounded-[4px] border border-transparent text-zinc-500 transition-colors hover:border-zinc-200 hover:bg-white hover:text-zinc-950';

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
          <tr className="border-b border-zinc-200 bg-white">
            {selectable && (
              <th scope="col" className="w-10 py-2.5 pl-5 pr-2 sm:pl-7">
                <input
                  type="checkbox"
                  checked={allSelected}
                  onChange={onToggleSelectAll}
                  aria-label="Select all documents on page"
                  className="h-3.5 w-3.5 rounded-[2px] border-zinc-300 accent-zinc-900"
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
                  className="px-4 py-2.5 text-left text-[11px] font-medium text-zinc-500"
                  aria-sort={active ? (sortDir === 'asc' ? 'ascending' : 'descending') : 'none'}
                >
                  <button
                    type="button"
                    onClick={() => onSort(column.key)}
                    className={cn(
                      'group inline-flex items-center gap-1 rounded py-0.5 transition-colors hover:text-zinc-900',
                      active ? 'font-semibold text-zinc-900' : 'text-zinc-500',
                    )}
                  >
                    {column.label}
                    <SortIcon
                      size={11.5}
                      strokeWidth={2}
                      className={cn(
                        'transition-colors',
                        active ? 'text-zinc-900' : 'text-zinc-300 group-hover:text-zinc-500',
                      )}
                    />
                  </button>
                </th>
              );
            })}
            <th
              scope="col"
              className="py-2.5 pl-4 pr-5 text-right text-[11px] font-medium text-zinc-500 sm:pr-7"
            >
              Actions
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-zinc-100">
          {documents.map((doc) => {
            const tone = documentTypeTone[doc.type] ?? documentTypeTone.Other;
            return (
              <tr key={doc.id} className="group transition-colors hover:bg-surface">
                {selectable && (
                  <td className="py-3 pl-5 pr-2 sm:pl-7">
                    <input
                      type="checkbox"
                      checked={selectedIds!.has(doc.id)}
                      onChange={() => onToggleSelect!(doc.id)}
                      aria-label={`Select ${doc.name}`}
                      className="h-3.5 w-3.5 rounded-[2px] border-zinc-300 accent-zinc-900"
                    />
                  </td>
                )}
                <td className="px-4 py-3">
                  <div className="flex items-center gap-2.5">
                    <DocumentTypeIcon type={doc.type} size="sm" />
                    <div className="min-w-0">
                      <button
                        type="button"
                        onClick={() => onDetails(doc)}
                        className="block max-w-[240px] truncate text-left text-[12.5px] font-medium text-zinc-900 transition-colors hover:underline"
                        title={doc.name}
                      >
                        {doc.name}
                      </button>
                      <p className="mt-0.5 truncate font-mono text-[10.5px] text-zinc-400">
                        {doc.vendor ?? doc.documentNumber ?? doc.id.slice(0, 8)}
                      </p>
                    </div>
                  </div>
                </td>
                <td className="px-4 py-3">
                  <span className="inline-flex items-center gap-1.5 text-[12px] text-zinc-700">
                    <span
                      className="h-1.5 w-1.5 rounded-full"
                      style={{ backgroundColor: tone.hex }}
                    />
                    {doc.type}
                    {doc.classificationNeedsReview && (
                      <span
                        className="rounded-[3px] border border-amber-200 bg-amber-50 px-1 py-0.5 text-[9.5px] font-medium text-amber-800"
                        title="Document category needs confirmation"
                      >
                        Confirm
                      </span>
                    )}
                  </span>
                </td>
                <td className="whitespace-nowrap px-4 py-3 font-mono text-[11.5px] text-zinc-500">
                  {formatShortDate(doc.uploadedAt)}
                </td>
                <td className="whitespace-nowrap px-4 py-3 font-mono text-[11.5px] tabular-nums text-zinc-500">
                  {formatBytes(doc.sizeBytes)}
                  <span className="ml-1 text-zinc-300">·</span>
                  <span className="ml-1 text-[10.5px] text-zinc-400">
                    {doc.pages} {doc.pages === 1 ? 'pg' : 'pgs'}
                  </span>
                </td>
                <td className="whitespace-nowrap px-4 py-3">
                  <StatusBadge status={doc.status} />
                </td>
                <td className="whitespace-nowrap px-4 py-3">
                  <VerificationBadge status={doc.verification} />
                </td>
                <td className="whitespace-nowrap py-3 pl-4 pr-5 text-right sm:pr-7">
                  <div className="inline-flex items-center justify-end gap-0.5">
                    <button
                      type="button"
                      onClick={() => onPreview(doc)}
                      className={iconButtonClass}
                      aria-label={`Preview ${doc.name}`}
                      title="Preview document"
                    >
                      <Eye size={14} />
                    </button>
                    <button
                      type="button"
                      onClick={() => onDetails(doc)}
                      className={iconButtonClass}
                      aria-label={`View details for ${doc.name}`}
                      title="Document details"
                    >
                      <Info size={14} />
                    </button>
                    {doc.status === 'pending_review' && (
                      <Link
                        to={`/review?doc=${doc.id}`}
                        className="ml-1 inline-flex h-7 items-center gap-1 rounded-[4px] border border-amber-200 bg-amber-50 px-2 text-[11px] font-medium text-amber-800 transition-colors hover:border-amber-300 hover:bg-amber-100"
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
                        className="inline-flex h-7 w-7 items-center justify-center rounded-[4px] border border-transparent text-zinc-400 transition-colors hover:border-red-200 hover:bg-red-50 hover:text-red-700"
                        aria-label={`Delete ${doc.name}`}
                        title="Delete document"
                      >
                        <Trash2 size={13.5} />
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
