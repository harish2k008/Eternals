import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Download,
  ExternalLink,
  Eye,
  FileText,
  Loader2,
  RefreshCw,
  RotateCcw,
  Search,
  ThumbsDown,
  ThumbsUp,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { ReviewCase, ReviewFlag, ReviewPriority } from '../types';
import { useApp } from '../hooks/useApp';
import { documentsService } from '../services/documentsService';
import { reviewService } from '../services/reviewService';
import { Badge } from '../components/common/Badge';
import { Button } from '../components/common/Button';
import { EmptyState } from '../components/common/EmptyState';
import { DocumentTypeIcon } from '../components/common/DocumentTypeIcon';
import { cn } from '../utils/cn';
import { formatDateTime, formatNumber, formatRelativeTime } from '../utils/format';
import { priorityMeta } from '../utils/status';

type PriorityFilter = 'All' | ReviewPriority;
type FieldViewFilter = 'all' | 'attention';
type PreviewStatus = 'idle' | 'loading' | 'ready' | 'error' | 'unsupported';

const SUPPORTED_IMAGE_EXTENSIONS = new Set(['png', 'jpg', 'jpeg', 'webp']);

function fieldStatusMeta(status?: string, reviewStatus?: string, issueCategory?: string, extractedValue?: string) {
  if (status === 'missing') {
    return { label: 'Missing', className: 'border-red-200 bg-red-50 text-red-700' };
  }
  if (status === 'error') {
    return { label: 'Invalid', className: 'border-red-200 bg-red-50 text-red-700' };
  }
  if (status === 'warning') {
    if (reviewStatus === 'approved') {
      return { label: 'Accepted', className: 'border-emerald-200 bg-emerald-50 text-emerald-700' };
    }
    if (reviewStatus === 'corrected') {
      return { label: 'Corrected', className: 'border-blue-200 bg-blue-50 text-blue-700' };
    }
    if (issueCategory === 'date_inconsistency') {
      return { label: 'Optional inconsistency', className: 'border-amber-200 bg-amber-50 text-amber-800' };
    }
    return { label: 'Needs attention', className: 'border-amber-200 bg-amber-50 text-amber-700' };
  }
  switch (reviewStatus) {
    case 'approved':
      return { label: 'Accepted', className: 'border-emerald-200 bg-emerald-50 text-emerald-700' };
    case 'corrected':
      return { label: 'Corrected', className: 'border-blue-200 bg-blue-50 text-blue-700' };
    case 'rejected':
      return { label: 'Rejected', className: 'border-red-200 bg-red-50 text-red-700' };
    default:
      if (extractedValue === 'Not present') {
        return { label: 'Not present', className: 'border-slate-200 bg-slate-50 text-slate-500' };
      }
      return { label: 'Valid', className: 'border-emerald-200 bg-emerald-50 text-emerald-700' };
  }
}

export default function ReviewPage() {
  const { documents, decisions, submitReview, refreshDocuments, refreshActivities, toast } = useApp();
  const [searchParams, setSearchParams] = useSearchParams();
  const docParam = searchParams.get('doc');

  const [queue, setQueue] = useState<ReviewCase[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [priorityFilter, setPriorityFilter] = useState<PriorityFilter>('All');
  const [selectedDocId, setSelectedDocId] = useState<string | null>(docParam);
  const [fieldView, setFieldView] = useState<FieldViewFilter>('all');

  // Original document preview state
  const [refreshing, setRefreshing] = useState(false);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewStatus, setPreviewStatus] = useState<PreviewStatus>('idle');
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [imageLoaded, setImageLoaded] = useState(false);
  const [imageZoom, setImageZoom] = useState(1);
  const [confirmingQuality, setConfirmingQuality] = useState(false);
  const refreshingRef = useRef(false);
  const previewSeqRef = useRef(0);
  const activeUrlRef = useRef<string | null>(null);

  // Single document-level Accept / Reject decision state
  const [comment, setComment] = useState('');
  const [commentError, setCommentError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const submittingRef = useRef(false);

  const docById = useMemo(() => new Map(documents.map((doc) => [doc.id, doc])), [documents]);

  const revokePreviewUrl = useCallback(() => {
    if (activeUrlRef.current) {
      URL.revokeObjectURL(activeUrlRef.current);
      activeUrlRef.current = null;
    }
  }, []);

  const loadQueue = useCallback(async () => {
    setLoading(true);
    try {
      const cases = await reviewService.listQueue();
      setQueue(cases);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load review queue.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadQueue();
  }, [loadQueue, documents.length]);

  const filteredQueue = useMemo(() => {
    const query = search.trim().toLowerCase();
    return queue.filter((item) => {
      if (priorityFilter !== 'All' && item.priority !== priorityFilter) return false;
      if (!query) return true;
      const doc = docById.get(item.documentId);
      return (
        (doc?.name ?? '').toLowerCase().includes(query) ||
        (doc?.vendor ?? '').toLowerCase().includes(query) ||
        item.flags.some((f) => f.fieldLabel.toLowerCase().includes(query))
      );
    });
  }, [queue, priorityFilter, search, docById]);

  useEffect(() => {
    if (queue.length === 0) {
      setSelectedDocId(null);
      return;
    }
    if (selectedDocId && queue.some((item) => item.documentId === selectedDocId)) return;
    const preferred = docParam && queue.some((item) => item.documentId === docParam) ? docParam : null;
    setSelectedDocId(preferred ?? filteredQueue[0]?.documentId ?? queue[0].documentId);
  }, [queue, filteredQueue, selectedDocId, docParam]);

  const activeCase = selectedDocId ? queue.find((c) => c.documentId === selectedDocId) ?? null : null;
  const activeDoc = activeCase ? docById.get(activeCase.documentId) ?? null : null;

  const docMime = activeDoc?.mimeType?.toLowerCase() ?? '';
  const docExt = activeDoc?.extension?.toLowerCase() ?? '';
  const isPdf = Boolean(activeDoc && (docMime === 'application/pdf' || docExt === 'pdf'));
  const isImage = Boolean(
    activeDoc && (docMime.startsWith('image/') || SUPPORTED_IMAGE_EXTENSIONS.has(docExt)),
  );
  const canPreviewInBrowser = isPdf || isImage;

  const loadPreview = useCallback(
    async (docId: string, expectPdf: boolean, forceRefresh = false) => {
      const seq = previewSeqRef.current + 1;
      previewSeqRef.current = seq;
      revokePreviewUrl();
      setPreviewUrl(null);
      setPreviewError(null);
      setImageLoaded(false);
      setPreviewStatus('loading');

      try {
        const blob = await documentsService.fetchPreviewBlob(docId, { forceRefresh });
        if (previewSeqRef.current !== seq) return;
        if (blob.size === 0) {
          setPreviewStatus('error');
          setPreviewError('The document file is empty or corrupted.');
          return;
        }
        if (expectPdf) {
          const header = await blob.slice(0, 5).text();
          if (previewSeqRef.current !== seq) return;
          if (!header.startsWith('%PDF-')) {
            setPreviewStatus('error');
            setPreviewError('This PDF file appears to be corrupted or is not a valid PDF.');
            return;
          }
        }
        const url = URL.createObjectURL(blob);
        if (previewSeqRef.current !== seq) {
          URL.revokeObjectURL(url);
          return;
        }
        activeUrlRef.current = url;
        setPreviewUrl(url);
        setPreviewStatus('ready');
      } catch (err) {
        if (previewSeqRef.current !== seq) return;
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setPreviewStatus('error');
        setPreviewError(err instanceof Error ? err.message : 'Unable to load source preview.');
      }
    },
    [revokePreviewUrl],
  );

  // Reset form & preview when switching documents.
  useEffect(() => {
    setComment('');
    setCommentError('');
    setImageZoom(1);
    setFieldView('all');

    if (!selectedDocId) {
      previewSeqRef.current += 1;
      revokePreviewUrl();
      setPreviewUrl(null);
      setPreviewError(null);
      setPreviewStatus('idle');
      return;
    }

    if (activeDoc && !canPreviewInBrowser) {
      previewSeqRef.current += 1;
      revokePreviewUrl();
      setPreviewUrl(null);
      setPreviewError(null);
      setPreviewStatus('unsupported');
      return;
    }

    void loadPreview(selectedDocId, isPdf, false);

    return () => {
      previewSeqRef.current += 1;
      revokePreviewUrl();
    };
  }, [selectedDocId, activeDoc?.id, canPreviewInBrowser, isPdf, loadPreview, revokePreviewUrl]);

  const handleRefresh = useCallback(async () => {
    if (refreshingRef.current) return;
    refreshingRef.current = true;
    setRefreshing(true);
    try {
      await Promise.all([loadQueue(), refreshDocuments(), refreshActivities()]);
      toast('Review queue refreshed.', 'info');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to refresh review queue.', 'error');
    } finally {
      refreshingRef.current = false;
      setRefreshing(false);
    }
  }, [loadQueue, refreshDocuments, refreshActivities, toast]);

  const syncAfterAction = useCallback(async () => {
    await Promise.all([loadQueue(), refreshDocuments(), refreshActivities()]);
  }, [loadQueue, refreshDocuments, refreshActivities]);

  const handleApproveImageQuality = async () => {
    if (!activeCase || confirmingQuality) return;
    setConfirmingQuality(true);
    try {
      const res = await reviewService.approveImageQuality(activeCase.documentId);
      if (res.finalized) {
        toast('Image quality confirmed. All checks complete — moved to Final Verification!', 'success');
      } else {
        toast('Image quality confirmed as legible. Resolve remaining flagged fields.', 'success');
      }
      await syncAfterAction();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to confirm image quality.', 'error');
    } finally {
      setConfirmingQuality(false);
    }
  };

  const handleDownload = async () => {
    if (!activeDoc) return;
    try {
      await documentsService.download(activeDoc.id, activeDoc.name);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Download failed.', 'error');
    }
  };

  const decisionList = useMemo(
    () =>
      Object.values(decisions).sort(
        (a, b) => new Date(b.decidedAt).getTime() - new Date(a.decidedAt).getTime(),
      ),
    [decisions],
  );

  const handleDecision = async (decision: 'approved' | 'rejected') => {
    if (!activeCase || submittingRef.current) return;
    const trimmed = comment.trim();
    if (decision === 'approved' && activeCase.canAccept === false) {
      const reason =
        activeCase.blockingReasons?.[0] ??
        'Required fields are missing or failed validation. Reject this document instead.';
      setCommentError(reason);
      toast(reason, 'error');
      return;
    }
    if (decision === 'rejected' && !trimmed) {
      setCommentError('Add a reviewer comment explaining why this document is rejected.');
      return;
    }
    setCommentError('');
    submittingRef.current = true;
    setSubmitting(true);
    try {
      const outcome = await submitReview(activeCase.documentId, decision, trimmed);
      setComment('');
      await loadQueue();
      if (decision === 'rejected' || outcome?.finalized !== false) {
        setSearchParams(
          (prev) => {
            const next = new URLSearchParams(prev);
            next.delete('doc');
            return next;
          },
          { replace: true },
        );
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to submit review decision.';
      setCommentError(message);
      toast(message, 'error');
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  const attentionCount = activeCase
    ? activeCase.attentionCount ??
      activeCase.flags.filter(
        (f) => f.status === 'missing' || f.status === 'error' || f.status === 'warning' || f.reviewStatus === 'pending',
      ).length
    : 0;
  const blockingReasons = activeCase?.blockingReasons ?? [];
  const canAccept = activeCase ? activeCase.canAccept !== false && blockingReasons.length === 0 : false;

  // Complete list of ALL document fields (valid, missing, low-confidence, invalid/conflicting)
  const allCaseFields: ReviewFlag[] = useMemo(() => {
    if (!activeCase) return [];
    if (Array.isArray(activeCase.allFields) && activeCase.allFields.length > 0) {
      return activeCase.allFields;
    }
    return activeCase.flags;
  }, [activeCase]);

  const attentionFields = useMemo(
    () =>
      allCaseFields.filter(
        (f) =>
          f.needsAttention ||
          f.status === 'missing' ||
          f.status === 'error' ||
          f.status === 'warning' ||
          f.reviewStatus === 'pending',
      ),
    [allCaseFields],
  );

  const displayedFields = fieldView === 'attention' ? attentionFields : allCaseFields;
  const pdfSrc = previewUrl ? `${previewUrl}#toolbar=1&navpanes=0&view=FitH` : null;

  return (
    <div className="min-w-0">
      {/* Header & Inline Metrics Band */}
      <header className="flex flex-col justify-between gap-4 border-b border-zinc-200 px-5 pb-4 pt-5 sm:px-7 xl:flex-row xl:items-end">
        <div className="min-w-0">
          <h2 className="page-heading">Human Verification</h2>
          <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] text-zinc-500">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
              <strong className="font-mono font-semibold text-zinc-900">{formatNumber(queue.length)}</strong> awaiting
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-1.5 w-1.5 rounded-full bg-red-600" />
              <strong className="font-mono font-semibold text-zinc-900">
                {formatNumber(queue.filter((c) => c.priority === 'High').length)}
              </strong> high priority
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-600" />
              <strong className="font-mono font-semibold text-zinc-900">
                {formatNumber(decisionList.filter((d) => d.decision === 'approved').length)}
              </strong> approved
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-1.5 w-1.5 rounded-full bg-zinc-400" />
              <strong className="font-mono font-semibold text-zinc-900">
                {formatNumber(decisionList.filter((d) => d.decision === 'rejected').length)}
              </strong> rejected
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search size={13} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-zinc-400" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search queue..."
              className="input h-8 w-[190px] pl-8 text-[12px]"
            />
          </div>
          <select
            value={priorityFilter}
            onChange={(e) => setPriorityFilter(e.target.value as PriorityFilter)}
            className="select h-8 w-[112px] text-[12px]"
          >
            <option value="All">All priority</option>
            <option value="High">High</option>
            <option value="Medium">Medium</option>
            <option value="Low">Low</option>
          </select>
          <Button
            variant="outline"
            size="sm"
            disabled={refreshing}
            onClick={() => void handleRefresh()}
            leftIcon={<RefreshCw size={13} className={cn(refreshing && 'animate-spin')} />}
          >
            {refreshing ? 'Refreshing…' : 'Refresh'}
          </Button>
        </div>
      </header>

      {error && (
        <div className="mx-5 mt-4 rounded-[4px] border border-red-200 bg-red-50 px-3.5 py-2.5 text-[12px] text-red-800 sm:mx-7">
          {error}
        </div>
      )}

      {loading ? (
        <div className="flex items-center justify-center py-16 text-[12.5px] text-zinc-500">
          <Loader2 size={16} className="mr-2 animate-spin text-zinc-700" />
          Loading review queue…
        </div>
      ) : queue.length === 0 ? (
        <EmptyState
          icon={CheckCircle2}
          title="Review queue is clear"
          description="Documents with low extraction reliability, validation mismatches, or quality warnings will appear here."
          className="py-20"
        />
      ) : (
        <>
          {/* Compact Queue Selector Strip */}
          <div className="border-b border-zinc-200 bg-surface px-5 py-2.5 sm:px-7">
            {filteredQueue.length === 0 ? (
              <p className="py-2 text-center text-[12px] text-zinc-500">
                No review cases match your search or priority filter.
              </p>
            ) : (
              <div className="flex gap-2 overflow-x-auto pb-0.5">
                {filteredQueue.map((item) => {
                  const doc = docById.get(item.documentId);
                  const active = item.documentId === selectedDocId;
                  const itemAttention =
                    item.attentionCount ??
                    item.flags.filter(
                      (f) => f.status === 'missing' || f.status === 'error' || f.status === 'warning' || f.reviewStatus === 'pending',
                    ).length;
                  return (
                    <button
                      key={item.documentId}
                      type="button"
                      onClick={() => {
                        setSelectedDocId(item.documentId);
                        setSearchParams({ doc: item.documentId }, { replace: true });
                      }}
                      className={cn(
                        'flex min-w-[230px] max-w-[290px] shrink-0 items-start gap-2.5 rounded-[4px] border px-3 py-2 text-left transition-colors',
                        active
                          ? 'border-zinc-900 bg-white shadow-[inset_2px_0_0_#16a34a]'
                          : 'border-zinc-200 bg-white/75 hover:border-zinc-300 hover:bg-white',
                      )}
                    >
                      <DocumentTypeIcon type={doc?.type ?? 'Other'} size="sm" />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[12px] font-medium text-zinc-900">
                          {doc?.name ?? item.documentId}
                        </p>
                        <p className="truncate font-mono text-[10.5px] text-zinc-500">
                          {doc?.type ?? 'Document'} · {itemAttention} flagged · {formatRelativeTime(item.submittedAt)}
                        </p>
                      </div>
                      <Badge className={priorityMeta[item.priority]}>{item.priority}</Badge>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {activeCase && (
            <div className="border-b border-zinc-200">
              {/* Active Case Utility Bar */}
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-200 bg-white px-5 py-3 sm:px-7">
                <div className="min-w-0">
                  <h3 className="truncate text-[14px] font-semibold tracking-[-0.01em] text-zinc-950">
                    {activeDoc?.name ?? activeCase.documentId}
                  </h3>
                  <p className="mt-0.5 text-[11.5px] text-zinc-500">
                    {activeDoc?.type ?? 'Document'} ·{' '}
                    <span className="font-mono text-zinc-700">{allCaseFields.length}</span> total field
                    {allCaseFields.length === 1 ? '' : 's'} ·{' '}
                    <span className="font-mono font-medium text-amber-800">{attentionCount}</span> require
                    {attentionCount === 1 ? 's' : ''} attention
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Link
                    to={`/pipeline?doc=${activeCase.documentId}`}
                    className="inline-flex h-7 items-center rounded-[4px] border border-zinc-200 bg-white px-2.5 text-[11.5px] font-medium text-zinc-700 hover:border-zinc-300 hover:bg-surface"
                  >
                    Pipeline
                  </Link>
                  <Link
                    to={`/extraction?doc=${activeCase.documentId}`}
                    className="inline-flex h-7 items-center rounded-[4px] border border-zinc-200 bg-white px-2.5 text-[11.5px] font-medium text-zinc-700 hover:border-zinc-300 hover:bg-surface"
                  >
                    Final Verification
                  </Link>
                  {activeDoc && (
                    <Button
                      variant="outline"
                      size="xs"
                      onClick={() => void handleDownload()}
                      leftIcon={<Download size={12.5} />}
                    >
                      Download
                    </Button>
                  )}
                </div>
              </div>

              {/* Side-by-side Split Workbench */}
              <div className="grid grid-cols-1 divide-y divide-zinc-200 lg:grid-cols-12 lg:divide-x lg:divide-y-0">
                {/* LEFT PANEL: Archival Document Stage (sticky) */}
                <section
                  aria-label="Original document viewer"
                  className="flex flex-col bg-stage lg:col-span-6 lg:sticky lg:top-[52px] lg:self-start"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-200/90 bg-white/90 px-4 py-2 text-[11.5px] font-medium text-zinc-600">
                    <span className="inline-flex items-center gap-1.5 text-zinc-800">
                      <Eye size={13} className="text-zinc-400" />
                      Source document
                    </span>
                    <div className="flex items-center gap-1">
                      {isImage && previewStatus === 'ready' && (
                        <>
                          <button
                            type="button"
                            onClick={() => setImageZoom((z) => Math.max(0.5, Number((z - 0.25).toFixed(2))))}
                            disabled={imageZoom <= 0.5}
                            className="rounded p-1 hover:bg-slate-100 disabled:opacity-40"
                            title="Zoom out"
                            aria-label="Zoom out"
                          >
                            <ZoomOut size={13} />
                          </button>
                          <button
                            type="button"
                            onClick={() => setImageZoom(1)}
                            className="rounded px-1.5 py-0.5 text-[10.5px] font-semibold tabular-nums hover:bg-slate-100"
                            title="Reset zoom"
                          >
                            {Math.round(imageZoom * 100)}%
                          </button>
                          <button
                            type="button"
                            onClick={() => setImageZoom((z) => Math.min(3, Number((z + 0.25).toFixed(2))))}
                            disabled={imageZoom >= 3}
                            className="rounded p-1 hover:bg-slate-100 disabled:opacity-40"
                            title="Zoom in"
                            aria-label="Zoom in"
                          >
                            <ZoomIn size={13} />
                          </button>
                        </>
                      )}
                      {isPdf && activeDoc && (
                        <span className="px-1 text-[10.5px] font-medium text-slate-400">
                          {activeDoc.pages} page{activeDoc.pages === 1 ? '' : 's'}
                        </span>
                      )}
                      {previewStatus === 'ready' && previewUrl && (
                        <button
                          type="button"
                          onClick={() => window.open(previewUrl, '_blank', 'noopener,noreferrer')}
                          className="rounded p-1 hover:bg-slate-100"
                          title="Open in new tab"
                          aria-label="Open original document in new tab"
                        >
                          <ExternalLink size={13} />
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="relative flex min-h-[380px] max-h-[72vh] flex-1 flex-col items-center justify-center overflow-auto p-3 lg:min-h-[560px]">
                    {previewStatus === 'unsupported' ? (
                      <div className="space-y-2 p-6 text-center">
                        <FileText size={28} className="mx-auto text-slate-400" />
                        <p className="text-[12.5px] font-medium text-slate-700">
                          Browser preview is unavailable for .{activeDoc?.extension ?? 'file'} files.
                        </p>
                        <Button variant="outline" size="sm" onClick={() => void handleDownload()} leftIcon={<Download size={13} />}>
                          Download original file
                        </Button>
                      </div>
                    ) : previewStatus === 'error' ? (
                      <div className="max-w-sm space-y-2 p-6 text-center">
                        <AlertTriangle size={24} className="mx-auto text-red-500" />
                        <p className="text-[12px] font-semibold text-slate-800">Unable to load source preview</p>
                        <p className="text-[11.5px] text-slate-600">{previewError}</p>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => selectedDocId && void loadPreview(selectedDocId, isPdf, true)}
                          leftIcon={<RotateCcw size={13} />}
                        >
                          Retry
                        </Button>
                      </div>
                    ) : previewStatus === 'loading' || !previewUrl ? (
                      <div className="flex items-center gap-2 text-[12px] text-slate-500">
                        <Loader2 size={15} className="animate-spin text-blue-600" />
                        Loading original document…
                      </div>
                    ) : isImage ? (
                      <>
                        {!imageLoaded && (
                          <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-stage/85 text-[12px] text-zinc-600">
                            <Loader2 size={15} className="mr-2 animate-spin text-blue-600" />
                            Rendering image…
                          </div>
                        )}
                        <img
                          key={activeCase.documentId}
                          src={previewUrl}
                          alt={activeDoc?.name ?? 'Original document'}
                          decoding="async"
                          onLoad={() => setImageLoaded(true)}
                          onError={() => {
                            setImageLoaded(false);
                            setPreviewStatus('error');
                            setPreviewError('This image file appears to be corrupted or unreadable.');
                          }}
                          style={
                            imageZoom === 1
                              ? undefined
                              : { width: `${Math.round(imageZoom * 100)}%`, maxWidth: 'none' }
                          }
                          className={cn(
                            'rounded-[2px] border border-zinc-300/70 bg-white object-contain shadow-card transition-opacity',
                            imageZoom === 1 && 'max-h-[66vh] w-auto',
                            imageLoaded ? 'opacity-100' : 'opacity-0',
                          )}
                        />
                      </>
                    ) : isPdf && pdfSrc ? (
                      <iframe
                        key={activeCase.documentId}
                        src={pdfSrc}
                        title={activeDoc?.name ?? 'Document preview'}
                        className="h-[66vh] min-h-[520px] w-full rounded-[3px] border border-zinc-300/70 bg-white"
                      />
                    ) : null}
                  </div>
                </section>

                {/* RIGHT PANEL: All Extracted Information + Attention Details + Decision Footer */}
                <section
                  aria-label="Extracted information and review controls"
                  className="flex min-w-0 flex-col divide-y divide-slate-100 lg:col-span-6"
                >
                  {activeCase.imageQualityNeedsReview && (
                    <div className="flex flex-wrap items-start justify-between gap-3 bg-amber-50/80 px-4 py-3 text-[12px] text-amber-900">
                      <div className="flex items-start gap-2.5">
                        <AlertTriangle size={16} className="mt-0.5 shrink-0 text-amber-600" />
                        <div>
                          <p className="font-semibold">
                            Image quality is insufficient for reliable extraction
                            {activeCase.imageQualityScore !== null && activeCase.imageQualityScore !== undefined
                              ? ` (sharpness score: ${activeCase.imageQualityScore.toFixed(1)})`
                              : ''}
                          </p>
                          <ul className="mt-1 space-y-0.5 text-[11.5px] text-amber-800">
                            {(activeCase.imageQualityIssues ?? []).map((issue, idx) => (
                              <li key={idx}>• {issue.message}</li>
                            ))}
                          </ul>
                        </div>
                      </div>
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={confirmingQuality || submitting}
                        onClick={() => void handleApproveImageQuality()}
                        leftIcon={confirmingQuality ? <Loader2 size={12} className="animate-spin" /> : <Check size={12} />}
                        className="border-amber-300 bg-white text-amber-900 hover:bg-amber-100"
                      >
                        Confirm image legible
                      </Button>
                    </div>
                  )}

                  {activeCase.mathValidation?.applicable && !activeCase.mathValidation.passed && (
                    <div className="bg-red-50/70 px-4 py-3 text-[12px] text-red-900">
                      <p className="flex items-center gap-1.5 font-semibold">
                        <AlertTriangle size={15} className="shrink-0 text-red-600" />
                        Invoice mathematical mismatch detected ({activeCase.mathValidation.failedCount} check
                        {activeCase.mathValidation.failedCount === 1 ? '' : 's'} failed)
                      </p>
                      <ul className="mt-1.5 space-y-1 text-[11.5px] text-red-800">
                        {activeCase.mathValidation.checks
                          .filter((c) => !c.passed)
                          .map((c) => (
                            <li key={c.id}>
                              • <span className="font-semibold">{c.label}:</span> {c.message}
                            </li>
                          ))}
                      </ul>
                    </div>
                  )}

                  {activeCase.classificationNeedsReview && (
                    <div className="flex items-start gap-2.5 bg-amber-50/70 px-4 py-3 text-[12px] text-amber-800">
                      <AlertTriangle size={15} className="mt-0.5 shrink-0" />
                      <div>
                        <p className="font-semibold">Document category needs confirmation</p>
                        <p className="mt-0.5 text-[11.5px]">
                          Confirm or change the category in Document Details before finalizing final verification.
                        </p>
                      </div>
                    </div>
                  )}

                  {/* Summary of why review is needed */}
                  <div className="space-y-2 bg-slate-50 px-4 py-3 text-[11.5px] text-slate-700">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="font-semibold text-slate-900">Why this document needs review</p>
                      {activeCase.sensitivityLevel && (
                        <Badge
                          className={
                            activeCase.sensitivityLevel === 'high'
                              ? 'border-red-200 bg-red-50 text-red-700'
                              : activeCase.sensitivityLevel === 'medium'
                                ? 'border-amber-200 bg-amber-50 text-amber-700'
                                : 'border-slate-200 bg-white text-slate-600'
                          }
                        >
                          {activeCase.sensitivityLevel.charAt(0).toUpperCase() + activeCase.sensitivityLevel.slice(1)} sensitivity
                        </Badge>
                      )}
                    </div>
                    <p className="text-slate-700">
                      {activeCase.attentionSummary ??
                        activeCase.verificationReason ??
                        'Reason could not be determined – manual inspection required'}
                    </p>
                    {activeCase.attentionReasons && activeCase.attentionReasons.length > 1 && (
                      <ul className="space-y-1 pl-4 text-[11.5px] text-slate-700">
                        {activeCase.attentionReasons.map((reason, i) => (
                          <li key={i} className="list-disc">
                            {reason}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>

                  {/* Extracted fields header & underline tabs */}
                  <div className="px-5 pt-4 pb-2">
                    <div className="mb-0 flex flex-wrap items-center justify-between gap-2 border-b border-zinc-200">
                      <div className="flex items-center gap-4">
                        <button
                          type="button"
                          onClick={() => setFieldView('all')}
                          className={cn(
                            '-mb-px border-b-2 pb-2 text-[12px] font-medium transition-colors',
                            fieldView === 'all'
                              ? 'border-zinc-900 text-zinc-950'
                              : 'border-transparent text-zinc-500 hover:text-zinc-800',
                          )}
                        >
                          All fields
                          <span className="ml-1.5 font-mono text-[11px] text-zinc-400">{allCaseFields.length}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setFieldView('attention')}
                          className={cn(
                            '-mb-px border-b-2 pb-2 text-[12px] font-medium transition-colors',
                            fieldView === 'attention'
                              ? 'border-amber-600 text-zinc-950'
                              : 'border-transparent text-zinc-500 hover:text-zinc-800',
                          )}
                        >
                          Needs attention
                          <span className="ml-1.5 font-mono text-[11px] text-amber-700">{attentionFields.length}</span>
                        </button>
                      </div>
                    </div>

                    {displayedFields.length === 0 ? (
                      <p className="py-6 text-center text-[12px] text-zinc-500">
                        {fieldView === 'attention'
                          ? 'No individual fields are flagged. Switch to "All fields" to inspect all extracted values.'
                          : 'No extracted fields were recorded for this document.'}
                      </p>
                    ) : (
                      <ol className="-mx-5 divide-y divide-zinc-100">
                        {displayedFields.map((flag, idx) => {
                          const statusMeta = fieldStatusMeta(
                            flag.status,
                            flag.reviewStatus,
                            flag.issueCategory,
                            flag.extractedValue,
                          );
                          const isBlocking = flag.status === 'missing' || flag.status === 'error';
                          const isWarning = flag.status === 'warning' && flag.reviewStatus !== 'approved' && flag.reviewStatus !== 'corrected';
                          const isOptionalDateInconsistency =
                            !isBlocking && flag.issueCategory === 'date_inconsistency';
                          const isAbsentOptional =
                            flag.status === 'validated' && flag.extractedValue === 'Not present';

                          return (
                            <li
                              key={flag.id}
                              className={cn(
                                'border-l-2 px-5 py-3 transition-colors',
                                isBlocking && 'border-l-red-600 bg-red-50/30',
                                !isBlocking && isWarning && 'border-l-amber-500 bg-amber-50/30',
                                !isBlocking && !isWarning && !isAbsentOptional && 'border-l-transparent bg-white',
                                isAbsentOptional && 'border-l-transparent bg-surface/60',
                              )}
                            >
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="text-[11.5px] font-semibold tabular-nums text-slate-400">
                                  {idx + 1}.
                                </span>
                                <p className="text-[12.5px] font-semibold text-slate-900">{flag.fieldLabel}</p>
                                <Badge className={statusMeta.className}>{statusMeta.label}</Badge>
                                {flag.isRequired && (
                                  <Badge className="border-slate-200 bg-slate-100 text-slate-600">Required</Badge>
                                )}
                                {flag.isMasked && (
                                  <Badge className="border-slate-200 bg-slate-100 text-slate-600">Masked</Badge>
                                )}
                                {!isAbsentOptional && flag.confidence > 0 && (
                                  <span className="text-[11px] tabular-nums text-slate-500">
                                    {flag.confidence.toFixed(0)}% confidence
                                  </span>
                                )}
                                <span className="text-[10.5px] text-slate-400">
                                  Page {flag.page ?? 1}
                                  {flag.regionId ? ` · Region ${flag.regionId}` : ''}
                                </span>
                              </div>

                              <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 pl-5 text-[12px] text-slate-700">
                                <p>
                                  Extracted value:{' '}
                                  <span
                                    className={cn(
                                      isBlocking
                                        ? 'font-semibold text-red-700'
                                        : isAbsentOptional
                                          ? 'italic text-slate-400'
                                          : 'font-semibold text-slate-900',
                                    )}
                                  >
                                    {flag.extractedValue}
                                  </span>
                                </p>
                                {flag.originalValue && flag.originalValue !== flag.extractedValue && (
                                  <p className="text-slate-500">
                                    Original:{' '}
                                    <span className="font-medium line-through">{flag.originalValue}</span>
                                  </p>
                                )}
                                {flag.suggestedValue && (
                                  <p className="text-blue-700">
                                    Suggested: <span className="font-semibold">{flag.suggestedValue}</span>
                                  </p>
                                )}
                              </div>

                              {flag.comparisonDates && (
                                <div className="ml-5 mt-2 grid grid-cols-1 gap-2 rounded-md border border-amber-200 bg-amber-50/60 px-3 py-2 text-[11.5px] sm:grid-cols-2">
                                  <div>
                                    <p className="text-[10.5px] font-semibold uppercase tracking-wide text-amber-800">
                                      {flag.comparisonDates.issueDateLabel}
                                    </p>
                                    <p className="font-semibold text-slate-900">
                                      {flag.comparisonDates.issueDateValue}
                                    </p>
                                    <p className="text-[10.5px] text-slate-500">
                                      Page {flag.comparisonDates.issueDatePage ?? 1}
                                      {flag.comparisonDates.issueDateRegionId
                                        ? ` · Region ${flag.comparisonDates.issueDateRegionId}`
                                        : ''}
                                    </p>
                                  </div>
                                  <div>
                                    <p className="text-[10.5px] font-semibold uppercase tracking-wide text-amber-800">
                                      {flag.comparisonDates.dueDateLabel}
                                    </p>
                                    <p className="font-semibold text-slate-900">
                                      {flag.comparisonDates.dueDateValue}
                                    </p>
                                    <p className="text-[10.5px] text-slate-500">
                                      Page {flag.comparisonDates.dueDatePage ?? 1}
                                      {flag.comparisonDates.dueDateRegionId
                                        ? ` · Region ${flag.comparisonDates.dueDateRegionId}`
                                        : ''}
                                    </p>
                                  </div>
                                </div>
                              )}

                              {(flag.isFlagged || flag.needsAttention || flag.reasonForReview) &&
                                (flag.reasonForReview ?? flag.issue) && (
                                  <p className="mt-1 pl-5 text-[11.5px] text-slate-700">
                                    <span className="font-medium text-slate-800">Reason:</span>{' '}
                                    {flag.reasonForReview ?? flag.issue}
                                  </p>
                                )}

                              {flag.expectedRequirement && (
                                <p className="mt-0.5 pl-5 text-[11px] text-slate-600">
                                  <span className="font-medium text-slate-700">Requirement:</span>{' '}
                                  {flag.expectedRequirement}
                                </p>
                              )}

                              {flag.reviewerGuidance && (
                                <p className="mt-0.5 pl-5 text-[11px] text-slate-600">
                                  <span className="font-medium text-slate-700">What to inspect:</span>{' '}
                                  {flag.reviewerGuidance}
                                </p>
                              )}

                              {isBlocking && (
                                <p className="mt-1 pl-5 text-[11px] font-medium text-red-700">
                                  {flag.status === 'missing'
                                    ? 'Required field is missing — this document cannot be accepted as verified.'
                                    : 'Mandatory validation failed — this document cannot be accepted as verified.'}
                                </p>
                              )}

                              {isOptionalDateInconsistency && (
                                <p className="mt-1 pl-5 text-[11px] font-medium text-amber-800">
                                  Non-blocking optional-field inconsistency — both extracted dates are preserved. You may Accept (warning recorded in audit history) or Reject.
                                </p>
                              )}

                              {flag.reviewedAt && (
                                <p className="mt-1 pl-5 text-[10.5px] text-slate-500">
                                  Last recorded note by{' '}
                                  <span className="font-semibold">{flag.reviewedByName ?? 'Reviewer'}</span> ·{' '}
                                  {formatDateTime(flag.reviewedAt)}
                                  {flag.correctionReason ? ` · "${flag.correctionReason}"` : ''}
                                </p>
                              )}

                              {flag.evidence.length > 0 && (flag.isFlagged || flag.needsAttention) && (
                                <div className="mt-2 space-y-1 pl-5">
                                  {flag.evidence.map((ev, i) => (
                                    <p key={i} className="rounded bg-slate-50 px-2.5 py-1.5 text-[11px] text-slate-600">
                                      <span className="font-semibold">{ev.label}</span> ({ev.reference}): {ev.snippet}
                                    </p>
                                  ))}
                                </div>
                              )}
                            </li>
                          );
                        })}
                      </ol>
                    )}
                  </div>

                  {/* Document-level Accept / Reject footer */}
                  <div className="space-y-3 border-t border-zinc-200 bg-surface px-5 py-4">
                    {!canAccept && blockingReasons.length > 0 && (
                      <div className="rounded-[4px] border border-red-200 bg-red-50 px-3 py-2.5 text-[11.5px] text-red-800">
                        <p className="flex items-center gap-1.5 font-semibold">
                          <AlertTriangle size={14} className="shrink-0 text-red-600" />
                          Cannot accept this document until mandatory checks pass
                        </p>
                        <ul className="mt-1 space-y-0.5 pl-5 text-[11px]">
                          {blockingReasons.map((reason, i) => (
                            <li key={i}>• {reason}</li>
                          ))}
                        </ul>
                      </div>
                    )}

                    <textarea
                      value={comment}
                      onChange={(e) => {
                        setComment(e.target.value);
                        if (commentError) setCommentError('');
                      }}
                      rows={2}
                      placeholder="Add reviewer notes (required when rejecting)…"
                      className="w-full rounded-[4px] border border-zinc-200 bg-white px-3 py-2 text-[12px] text-zinc-900 placeholder:text-zinc-400 focus:border-zinc-900 focus:outline-none"
                    />
                    {commentError && <p className="text-[11.5px] text-red-700">{commentError}</p>}
                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        variant="success"
                        size="sm"
                        disabled={submitting || !canAccept}
                        title={
                          !canAccept
                            ? 'Required fields are missing or failed validation and cannot be accepted as verified.'
                            : undefined
                        }
                        onClick={() => void handleDecision('approved')}
                        leftIcon={submitting ? <Loader2 size={13} className="animate-spin" /> : <ThumbsUp size={13} />}
                      >
                        Accept
                      </Button>
                      <Button
                        variant="danger-outline"
                        size="sm"
                        disabled={submitting}
                        onClick={() => void handleDecision('rejected')}
                        leftIcon={<ThumbsDown size={13} />}
                      >
                        Reject
                      </Button>
                    </div>
                  </div>
                </section>
              </div>
            </div>
          )}

          {decisionList.length > 0 && (
            <section className="px-5 py-6 sm:px-7">
              <h3 className="section-heading pb-3">Recent decisions</h3>
              <div className="divide-y divide-zinc-100 border-t border-zinc-200">
                {decisionList.slice(0, 6).map((dec) => (
                  <div key={`${dec.documentId}-${dec.decidedAt}`} className="flex flex-wrap items-start justify-between gap-3 py-3 text-[12px]">
                    <div className="min-w-0">
                      <p className="font-medium text-zinc-900">
                        {docById.get(dec.documentId)?.name ?? dec.documentId}
                        <span className="mx-1.5 text-zinc-300">·</span>
                        <span className={dec.decision === 'approved' ? 'text-emerald-700' : 'text-red-700'}>
                          {dec.decision === 'approved' ? 'Accepted' : 'Rejected'}
                        </span>
                      </p>
                      {dec.comments && <p className="mt-0.5 text-[11.5px] text-zinc-500">{dec.comments}</p>}
                    </div>
                    <span className="shrink-0 font-mono text-[11px] text-zinc-400">
                      {dec.reviewer} · {formatDateTime(dec.decidedAt)}
                    </span>
                  </div>
                ))}
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
}
