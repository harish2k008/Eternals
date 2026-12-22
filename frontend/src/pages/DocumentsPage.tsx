import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  ChevronDown,
  Download,
  FileSearch,
  FileSpreadsheet,
  Loader2,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Trash2,
  UploadCloud,
  X,
} from 'lucide-react';
import {
  DOCUMENT_TYPES,
  type DocumentItem,
  type DocumentSortKey,
  type DocumentType,
  type ProcessingStatus,
  type SortDirection,
} from '../types';
import { useApp } from '../hooks/useApp';
import { documentsService } from '../services/documentsService';
import { Card } from '../components/common/Card';
import { Button } from '../components/common/Button';
import { EmptyState } from '../components/common/EmptyState';
import { Modal } from '../components/common/Modal';
import { Pagination } from '../components/common/Pagination';
import { DocumentTable } from '../components/documents/DocumentTable';
import { DocumentPreviewModal } from '../components/documents/DocumentPreviewModal';
import { cn } from '../utils/cn';
import { formatNumber } from '../utils/format';
import { processingStatusMeta, verificationStatusMeta } from '../utils/status';

type TypeFilter = 'all' | DocumentType;
type StatusFilter = 'all' | ProcessingStatus;
type ModalView = 'preview' | 'details';

const TYPE_OPTIONS: Array<{ value: TypeFilter; label: string }> = [
  { value: 'all', label: 'All document types' },
  ...DOCUMENT_TYPES.map((type) => ({ value: type, label: type })),
];

const STATUS_OPTIONS: Array<{ value: StatusFilter; label: string }> = [
  { value: 'all', label: 'All processing statuses' },
  { value: 'verified', label: 'Verified' },
  { value: 'pending_review', label: 'Pending review' },
  { value: 'failed', label: 'Failed' },
  { value: 'processing', label: 'Processing' },
];

export default function DocumentsPage() {
  const { documents, deleteDocument, refreshDocuments, refreshActivities, toast } = useApp();
  const [searchParams, setSearchParams] = useSearchParams();
  const searchParam = searchParams.get('search') ?? '';
  const docParam = searchParams.get('doc');

  const [search, setSearch] = useState(searchParam);
  const [typeFilter, setTypeFilter] = useState<TypeFilter>('all');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [sortKey, setSortKey] = useState<DocumentSortKey>('uploadedAt');
  const [sortDir, setSortDir] = useState<SortDirection>('desc');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(8);
  const [modalView, setModalView] = useState<ModalView>('preview');
  const modalDocId = docParam;
  const [deleteTarget, setDeleteTarget] = useState<DocumentItem | null>(null);
  const [deleting, setDeleting] = useState(false);
  const deletingRef = useRef(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [exportingFormat, setExportingFormat] = useState<'csv' | 'xlsx' | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const refreshingRef = useRef(false);

  const handleRefresh = async () => {
    if (refreshingRef.current) return;
    refreshingRef.current = true;
    setRefreshing(true);
    try {
      await Promise.all([refreshDocuments(), refreshActivities()]);
      toast('Documents refreshed.', 'info');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to refresh documents.', 'error');
    } finally {
      refreshingRef.current = false;
      setRefreshing(false);
    }
  };

  const toggleSelect = (docId: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(docId)) next.delete(docId);
      else next.add(docId);
      return next;
    });
  };

  const handleBulkExport = async (format: 'csv' | 'xlsx') => {
    const ids = Array.from(selectedIds).filter((id) => documents.some((d) => d.id === id));
    if (ids.length === 0 || exportingFormat) return;
    setExportingFormat(format);
    try {
      await documentsService.exportDocumentsBulk(
        ids,
        format,
        `eternals-verified-export-${new Date().toISOString().slice(0, 10)}.${format}`,
      );
      toast(`Exported ${ids.length} document${ids.length === 1 ? '' : 's'} as ${format.toUpperCase()}.`, 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : `Unable to export ${format.toUpperCase()}.`, 'error');
    } finally {
      setExportingFormat(null);
    }
  };

  useEffect(() => {
    if (searchParam !== search) {
      setSearch(searchParam);
      setPage(1);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParam]);

  const openDocument = (doc: DocumentItem, view: ModalView) => {
    setModalView(view);
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.set('doc', doc.id);
        return next;
      },
      { replace: true },
    );
  };

  const closeModal = () => {
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.delete('doc');
        return next;
      },
      { replace: true },
    );
  };

  const confirmDelete = async () => {
    if (!deleteTarget || deletingRef.current) return;
    deletingRef.current = true;
    setDeleting(true);
    try {
      await deleteDocument(deleteTarget.id);
      if (modalDocId === deleteTarget.id) closeModal();
      setDeleteTarget(null);
    } catch {
      toast('Failed to delete document. Please try again.', 'error');
    } finally {
      deletingRef.current = false;
      setDeleting(false);
    }
  };

  const handleSearchChange = (value: string) => {
    setSearch(value);
    setPage(1);
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (value.trim()) next.set('search', value);
        else next.delete('search');
        return next;
      },
      { replace: true },
    );
  };

  const clearFilters = () => {
    setSearch('');
    setTypeFilter('all');
    setStatusFilter('all');
    setPage(1);
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.delete('search');
        return next;
      },
      { replace: true },
    );
  };

  const handleSort = (key: DocumentSortKey) => {
    if (key === sortKey) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir(key === 'uploadedAt' || key === 'sizeBytes' ? 'desc' : 'asc');
    }
    setPage(1);
  };

  const filteredDocuments = useMemo(() => {
    const query = search.trim().toLowerCase();
    const filtered = documents.filter((doc) => {
      if (typeFilter !== 'all' && doc.type !== typeFilter) return false;
      if (statusFilter !== 'all' && doc.status !== statusFilter) return false;
      if (!query) return true;
      return (
        doc.name.toLowerCase().includes(query) ||
        doc.id.toLowerCase().includes(query) ||
        doc.type.toLowerCase().includes(query) ||
        (doc.vendor ?? '').toLowerCase().includes(query) ||
        (doc.documentNumber ?? '').toLowerCase().includes(query) ||
        doc.uploadedBy.toLowerCase().includes(query)
      );
    });

    const direction = sortDir === 'asc' ? 1 : -1;
    const valueFor = (doc: DocumentItem): string | number => {
      switch (sortKey) {
        case 'name':
          return doc.name.toLowerCase();
        case 'type':
          return doc.type;
        case 'uploadedAt':
          return new Date(doc.uploadedAt).getTime();
        case 'sizeBytes':
          return doc.sizeBytes;
        case 'status':
          return processingStatusMeta[doc.status].label;
        case 'verification':
          return verificationStatusMeta[doc.verification].label;
        default:
          return doc.name;
      }
    };

    return [...filtered].sort((a, b) => {
      const aValue = valueFor(a);
      const bValue = valueFor(b);
      let result = 0;
      if (typeof aValue === 'number' && typeof bValue === 'number') {
        result = aValue - bValue;
      } else {
        result = String(aValue).localeCompare(String(bValue));
      }
      if (result === 0) {
        result = new Date(b.uploadedAt).getTime() - new Date(a.uploadedAt).getTime();
      }
      return result * direction;
    });
  }, [documents, search, typeFilter, statusFilter, sortKey, sortDir]);

  const totalPages = Math.max(1, Math.ceil(filteredDocuments.length / pageSize));
  useEffect(() => {
    if (page > totalPages) setPage(totalPages);
  }, [page, totalPages]);

  const safePage = Math.min(page, totalPages);
  const pageDocuments = filteredDocuments.slice((safePage - 1) * pageSize, safePage * pageSize);
  const hasActiveFilters = search.trim() !== '' || typeFilter !== 'all' || statusFilter !== 'all';
  const activeFilterCount =
    (typeFilter !== 'all' ? 1 : 0) + (statusFilter !== 'all' ? 1 : 0) + (search.trim() ? 1 : 0);

  const modalDoc = modalDocId
    ? documents.find((doc) => doc.id === modalDocId) ?? null
    : null;

  const toggleSelectAllOnPage = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      const allOnPageSelected =
        pageDocuments.length > 0 && pageDocuments.every((doc) => next.has(doc.id));
      if (allOnPageSelected) {
        pageDocuments.forEach((doc) => next.delete(doc.id));
      } else {
        pageDocuments.forEach((doc) => next.add(doc.id));
      }
      return next;
    });
  };

  const activeSelectedCount = Array.from(selectedIds).filter((id) =>
    documents.some((doc) => doc.id === id),
  ).length;

  return (
    <div className="space-y-3.5">
      <Card
        title="All Documents"
        subtitle={`${formatNumber(documents.length)} record${documents.length === 1 ? '' : 's'} in your workspace`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {activeSelectedCount > 0 && (
              <>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={exportingFormat !== null}
                  onClick={() => void handleBulkExport('csv')}
                  leftIcon={exportingFormat === 'csv' ? <Loader2 size={13} className="animate-spin" /> : <Download size={13} />}
                >
                  Export CSV ({activeSelectedCount})
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={exportingFormat !== null}
                  onClick={() => void handleBulkExport('xlsx')}
                  leftIcon={exportingFormat === 'xlsx' ? <Loader2 size={13} className="animate-spin" /> : <FileSpreadsheet size={13} />}
                >
                  Export Excel ({activeSelectedCount})
                </Button>
              </>
            )}
            <Button
              variant="outline"
              size="sm"
              disabled={refreshing}
              onClick={() => void handleRefresh()}
              leftIcon={<RefreshCw size={13} className={cn(refreshing && 'animate-spin')} />}
            >
              {refreshing ? 'Refreshing…' : 'Refresh'}
            </Button>
            <Link
              to="/upload"
              className="inline-flex h-8 items-center gap-1.5 rounded-md bg-blue-600 px-3 text-xs font-semibold text-white shadow-sm shadow-blue-600/20 transition hover:bg-blue-700"
            >
              <UploadCloud size={14} />
              Upload documents
            </Link>
          </div>
        }
        bodyClassName="p-0"
      >
        <div className="flex flex-col gap-2.5 border-b border-slate-100 px-4 py-3 xl:flex-row xl:items-center xl:justify-between">
          <div className="flex flex-1 flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
            <div className="relative w-full sm:w-[260px]">
              <Search
                size={14}
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
              />
              <input
                value={search}
                onChange={(event) => handleSearchChange(event.target.value)}
                placeholder="Search name, ID, vendor..."
                aria-label="Search documents"
                className="input pl-8 pr-8"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => handleSearchChange('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-600"
                  aria-label="Clear search"
                >
                  <X size={13} />
                </button>
              )}
            </div>

            <div className="relative w-full sm:w-[190px]">
              <select
                value={typeFilter}
                onChange={(event) => {
                  setTypeFilter(event.target.value as TypeFilter);
                  setPage(1);
                }}
                aria-label="Filter by document type"
                className="select pr-8"
              >
                {TYPE_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
              <ChevronDown
                size={14}
                className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400"
              />
            </div>

            <div className="relative w-full sm:w-[192px]">
              <select
                value={statusFilter}
                onChange={(event) => {
                  setStatusFilter(event.target.value as StatusFilter);
                  setPage(1);
                }}
                aria-label="Filter by processing status"
                className="select pr-8"
              >
                {STATUS_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
              <ChevronDown
                size={14}
                className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400"
              />
            </div>

            {hasActiveFilters && (
              <Button
                variant="ghost"
                size="sm"
                onClick={clearFilters}
                leftIcon={<X size={13} />}
                className="self-start text-[11.5px] sm:self-auto"
              >
                Clear filters
              </Button>
            )}
          </div>

          <div className="flex shrink-0 items-center justify-between gap-3 xl:justify-end">
            <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-[11px] text-slate-500">
              <SlidersHorizontal size={13} className="text-slate-400" />
              {formatNumber(filteredDocuments.length)} of {formatNumber(documents.length)} records
              {activeFilterCount > 0 && (
                <span className="rounded-full border border-blue-200 bg-blue-50 px-1.5 py-0.5 text-[9.5px] font-semibold text-blue-700">
                  {activeFilterCount} active
                </span>
              )}
            </span>
            <label className="flex items-center gap-1.5 whitespace-nowrap text-[11px] text-slate-500">
              <span className="hidden sm:inline">Rows</span>
              <span className="relative">
                <select
                  value={pageSize}
                  onChange={(event) => {
                    setPageSize(Number(event.target.value));
                    setPage(1);
                  }}
                  aria-label="Rows per page"
                  className="h-8 cursor-pointer appearance-none rounded-md border border-slate-200 bg-white pl-2.5 pr-7 text-[11.5px] font-medium text-slate-600 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/15"
                >
                  {[8, 12, 20].map((size) => (
                    <option key={size} value={size}>
                      {size}
                    </option>
                  ))}
                </select>
                <ChevronDown
                  size={12}
                  className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-slate-400"
                />
              </span>
            </label>
          </div>
        </div>

        {pageDocuments.length > 0 ? (
          <DocumentTable
            documents={pageDocuments}
            sortKey={sortKey}
            sortDir={sortDir}
            onSort={handleSort}
            onPreview={(doc) => openDocument(doc, 'preview')}
            onDetails={(doc) => openDocument(doc, 'details')}
            onDelete={(doc) => setDeleteTarget(doc)}
            selectedIds={selectedIds}
            onToggleSelect={toggleSelect}
            onToggleSelectAll={toggleSelectAllOnPage}
          />
        ) : documents.length === 0 ? (
          <EmptyState
            icon={UploadCloud}
            title="No documents uploaded yet"
            description="Upload your first invoice, certificate, receipt, or report to begin information extraction and validation."
            action={
              <Link
                to="/upload"
                className="inline-flex h-8 items-center gap-1.5 rounded-md bg-blue-600 px-3 text-xs font-semibold text-white shadow-sm transition hover:bg-blue-700"
              >
                <UploadCloud size={14} />
                Upload document
              </Link>
            }
          />
        ) : (
          <EmptyState
            icon={FileSearch}
            title="No documents match these filters"
            description="Try a different document name, type or processing status, or clear filters."
            action={
              <Button variant="outline" size="sm" onClick={clearFilters}>
                Reset filters
              </Button>
            }
          />
        )}

        <Pagination
          page={safePage}
          pageSize={pageSize}
          totalItems={filteredDocuments.length}
          onPageChange={setPage}
          itemLabel="documents"
        />
      </Card>

      <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-[10.5px] text-slate-400">
        <span>Tip: click a document name to preview details, update its category, or download the source file.</span>
      </div>

      <DocumentPreviewModal
        document={modalDoc}
        initialView={modalView}
        onClose={closeModal}
        onRequestDelete={(doc) => setDeleteTarget(doc)}
      />

      <Modal
        open={Boolean(deleteTarget)}
        onClose={() => !deleting && setDeleteTarget(null)}
        size="sm"
        title="Delete Document?"
        bodyClassName="p-4 sm:p-5"
      >
        {deleteTarget && (
          <div className="space-y-4">
            <div className="flex items-start gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3 text-[12px] text-slate-700">
              <AlertTriangle size={16} className="mt-0.5 shrink-0 text-slate-500" />
              <div>
                <p className="font-semibold break-all text-slate-900">{deleteTarget.name}</p>
                <p className="mt-1 text-slate-600">
                  Are you sure you want to delete this document? This action cannot be undone.
                </p>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2">
              <Button variant="outline" size="sm" onClick={() => setDeleteTarget(null)} disabled={deleting}>
                Cancel
              </Button>
              <Button
                variant="primary"
                size="sm"
                onClick={confirmDelete}
                disabled={deleting}
                leftIcon={deleting ? <Loader2 size={13} className="animate-spin" /> : <Trash2 size={13} />}
                className="bg-red-600 hover:bg-red-700"
              >
                {deleting ? 'Deleting…' : 'Delete'}
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
