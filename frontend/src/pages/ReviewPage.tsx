import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Code2,
  Edit3,
  Loader2,
  Search,
  ShieldCheck,
  ThumbsDown,
  ThumbsUp,
  UserCheck,
} from 'lucide-react';
import type { ReviewCase, ReviewFlag, ReviewPriority } from '../types';
import { useApp } from '../hooks/useApp';
import { reviewService } from '../services/reviewService';
import { Card } from '../components/common/Card';
import { Badge } from '../components/common/Badge';
import { Button } from '../components/common/Button';
import { EmptyState } from '../components/common/EmptyState';
import { DocumentTypeIcon } from '../components/common/DocumentTypeIcon';
import { cn } from '../utils/cn';
import { formatDateTime, formatNumber, formatRelativeTime } from '../utils/format';
import { priorityMeta } from '../utils/status';

type PriorityFilter = 'All' | ReviewPriority;

function reviewBadgeMeta(reviewStatus?: string) {
  switch (reviewStatus) {
    case 'approved':
      return { label: 'Approved', className: 'border-emerald-200 bg-emerald-50 text-emerald-700' };
    case 'corrected':
      return { label: 'Corrected', className: 'border-blue-200 bg-blue-50 text-blue-700' };
    case 'rejected':
      return { label: 'Rejected', className: 'border-red-200 bg-red-50 text-red-700' };
    default:
      return { label: 'Pending review', className: 'border-amber-200 bg-amber-50 text-amber-700' };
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

  // Per-field interactive review state
  const [confirmApproveKey, setConfirmApproveKey] = useState<string | null>(null);
  const [approveNote, setApproveNote] = useState('');
  const [editingFieldKey, setEditingFieldKey] = useState<string | null>(null);
  const [editValue, setEditValue] = useState('');
  const [editReason, setEditReason] = useState('');
  const [editError, setEditError] = useState('');
  const [busyFieldKey, setBusyFieldKey] = useState<string | null>(null);
  const [showOutput, setShowOutput] = useState(false);

  // Document-level reject / finalize state
  const [comment, setComment] = useState('');
  const [commentError, setCommentError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const docById = useMemo(() => new Map(documents.map((doc) => [doc.id, doc])), [documents]);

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

  // Clear inline editor state when switching documents.
  useEffect(() => {
    setConfirmApproveKey(null);
    setApproveNote('');
    setEditingFieldKey(null);
    setEditValue('');
    setEditReason('');
    setEditError('');
    setShowOutput(false);
  }, [selectedDocId]);

  const activeCase = selectedDocId ? queue.find((c) => c.documentId === selectedDocId) ?? null : null;
  const activeDoc = activeCase ? docById.get(activeCase.documentId) ?? null : null;

  const decisionList = useMemo(
    () =>
      Object.values(decisions).sort(
        (a, b) => new Date(b.decidedAt).getTime() - new Date(a.decidedAt).getTime(),
      ),
    [decisions],
  );

  const syncAfterAction = useCallback(async () => {
    await Promise.all([loadQueue(), refreshDocuments(), refreshActivities()]);
  }, [loadQueue, refreshDocuments, refreshActivities]);

  const handleApproveField = async (flag: ReviewFlag) => {
    if (!activeCase) return;
    setBusyFieldKey(flag.fieldId);
    try {
      const res = await reviewService.approveField(activeCase.documentId, flag.fieldId, approveNote.trim());
      setConfirmApproveKey(null);
      setApproveNote('');
      if (res.finalized) {
        toast(`"${flag.fieldLabel}" approved. All reviews complete — final verification sealed!`, 'success');
      } else if (res.unresolvedCount === 0) {
        toast(`"${flag.fieldLabel}" approved. Check remaining validation errors before sealing.`, 'warning');
      } else {
        toast(`"${flag.fieldLabel}" approved. ${res.unresolvedCount} field${res.unresolvedCount === 1 ? '' : 's'} remaining.`, 'success');
      }
      await syncAfterAction();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to approve field.', 'error');
    } finally {
      setBusyFieldKey(null);
    }
  };

  const handleStartCorrect = (flag: ReviewFlag) => {
    setConfirmApproveKey(null);
    setEditingFieldKey(flag.fieldId);
    setEditValue(flag.extractedValue === '—' ? '' : flag.extractedValue);
    setEditReason(flag.correctionReason ?? '');
    setEditError('');
  };

  const handleSaveCorrection = async (flag: ReviewFlag) => {
    if (!activeCase) return;
    if (!editReason.trim()) {
      setEditError('Enter a reason explaining why this value was corrected.');
      return;
    }
    setEditError('');
    setBusyFieldKey(flag.fieldId);
    try {
      const res = await reviewService.correctField(
        activeCase.documentId,
        flag.fieldId,
        editValue.trim() === '' ? null : editValue.trim(),
        editReason.trim(),
      );
      setEditingFieldKey(null);
      setEditValue('');
      setEditReason('');
      if (res.finalized) {
        toast(`"${flag.fieldLabel}" corrected. All reviews complete — final verification sealed!`, 'success');
      } else if (res.unresolvedCount === 0) {
        toast(`"${flag.fieldLabel}" corrected. Review remaining validation errors before sealing.`, 'warning');
      } else {
        toast(`"${flag.fieldLabel}" corrected. ${res.unresolvedCount} field${res.unresolvedCount === 1 ? '' : 's'} remaining.`, 'success');
      }
      await syncAfterAction();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to save field correction.', 'error');
    } finally {
      setBusyFieldKey(null);
    }
  };

  const handleFinalize = async () => {
    if (!activeCase) return;
    setSubmitting(true);
    try {
      const res = await reviewService.finalizeReview(activeCase.documentId);
      if (res.finalized) {
        toast('Final verification passed and sealed. Document is now APPROVED.', 'success');
      } else {
        toast(
          `Final verification failed on ${res.failedFields?.length ?? 0} field(s). Resolve errors and retry.`,
          'error',
        );
      }
      await syncAfterAction();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Cannot finalize verification yet.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDecision = async (decision: 'approved' | 'rejected') => {
    if (!activeCase) return;
    const trimmed = comment.trim();
    if (decision === 'rejected' && !trimmed) {
      setCommentError('Add a reviewer comment explaining why this document is rejected.');
      return;
    }
    setCommentError('');
    setSubmitting(true);
    try {
      await submitReview(activeCase.documentId, decision, trimmed);
      setComment('');
      await loadQueue();
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          next.delete('doc');
          return next;
        },
        { replace: true },
      );
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to submit review decision.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const unresolvedCount = activeCase
    ? activeCase.unresolvedCount ?? activeCase.flags.filter((f) => f.reviewStatus !== 'approved' && f.reviewStatus !== 'corrected').length
    : 0;
  const resolvedCount = activeCase
    ? activeCase.resolvedCount ?? activeCase.flags.filter((f) => f.reviewStatus === 'approved' || f.reviewStatus === 'corrected').length
    : 0;
  const totalFlagged = activeCase ? activeCase.totalFlaggedCount ?? activeCase.flags.length : 0;

  return (
    <div className="space-y-3.5">
      <section className="grid grid-cols-2 gap-3.5 xl:grid-cols-4">
        {[
          { label: 'Awaiting review', value: queue.length, icon: UserCheck, tone: 'text-amber-600 bg-amber-50 border-amber-100' },
          { label: 'High priority', value: queue.filter((c) => c.priority === 'High').length, icon: AlertTriangle, tone: 'text-red-600 bg-red-50 border-red-100' },
          { label: 'Approved', value: decisionList.filter((d) => d.decision === 'approved').length, icon: ThumbsUp, tone: 'text-emerald-600 bg-emerald-50 border-emerald-100' },
          { label: 'Rejected', value: decisionList.filter((d) => d.decision === 'rejected').length, icon: ThumbsDown, tone: 'text-slate-600 bg-slate-50 border-slate-200' },
        ].map((tile) => {
          const Icon = tile.icon;
          return (
            <article key={tile.label} className="card flex items-start justify-between gap-3 p-3.5">
              <div>
                <p className="text-[10.5px] font-semibold uppercase tracking-wide text-slate-500">{tile.label}</p>
                <p className="mt-1.5 text-[24px] font-bold leading-none tabular-nums text-slate-900">
                  {formatNumber(tile.value)}
                </p>
              </div>
              <span className={cn('flex h-9 w-9 items-center justify-center rounded-lg border', tile.tone)}>
                <Icon size={16} />
              </span>
            </article>
          );
        })}
      </section>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-[12px] text-red-700">
          {error}
        </div>
      )}

      {loading ? (
        <Card bodyClassName="flex items-center justify-center py-12 text-[12px] text-slate-500">
          <Loader2 size={16} className="mr-2 animate-spin text-blue-600" />
          Loading review queue…
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-3.5 xl:grid-cols-12">
          <div className="space-y-3.5 xl:col-span-4">
            <Card title="Review queue" subtitle={`${queue.length} open case${queue.length === 1 ? '' : 's'}`} bodyClassName="p-0">
              <div className="flex gap-2 border-b border-slate-100 p-3">
                <div className="relative flex-1">
                  <Search size={13} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search queue..."
                    className="input h-8 w-full pl-8 text-[12px]"
                  />
                </div>
                <select
                  value={priorityFilter}
                  onChange={(e) => setPriorityFilter(e.target.value as PriorityFilter)}
                  className="select h-8 w-[100px] text-[12px]"
                >
                  <option value="All">All</option>
                  <option value="High">High</option>
                  <option value="Medium">Medium</option>
                  <option value="Low">Low</option>
                </select>
              </div>
              {filteredQueue.length === 0 ? (
                <div className="p-6 text-center text-[12px] text-slate-500">
                  No documents currently require human review.
                </div>
              ) : (
                <ul className="divide-y divide-slate-100">
                  {filteredQueue.map((item) => {
                    const doc = docById.get(item.documentId);
                    const active = item.documentId === selectedDocId;
                    const pending = item.unresolvedCount ?? item.flags.length;
                    return (
                      <li key={item.documentId}>
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedDocId(item.documentId);
                            setSearchParams({ doc: item.documentId }, { replace: true });
                          }}
                          className={cn(
                            'flex w-full items-start gap-2.5 px-3.5 py-3 text-left transition',
                            active ? 'bg-blue-50/70' : 'hover:bg-slate-50',
                          )}
                        >
                          <DocumentTypeIcon type={doc?.type ?? 'Other'} size="sm" />
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-[12px] font-semibold text-slate-800">
                              {doc?.name ?? item.documentId}
                            </p>
                            <p className="text-[10.5px] text-slate-500">
                              {pending} unresolved · {formatRelativeTime(item.submittedAt)}
                            </p>
                          </div>
                          <Badge className={priorityMeta[item.priority]}>{item.priority}</Badge>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </Card>
          </div>

          <div className="space-y-3.5 xl:col-span-8">
            {!activeCase ? (
              <Card>
                <EmptyState
                  icon={CheckCircle2}
                  title="Review queue is clear"
                  description="Documents with low-confidence fields, validation mismatches, or uncertain classifications will appear here."
                />
              </Card>
            ) : (
              <>
                <Card
                  title={activeDoc?.name ?? activeCase.documentId}
                  subtitle={`${activeDoc?.type ?? 'Document'} · ${activeCase.workflowState ?? 'PENDING_REVIEW'} · ${resolvedCount} of ${totalFlagged} field${totalFlagged === 1 ? '' : 's'} resolved`}
                  actions={
                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => setShowOutput((prev) => !prev)}
                        leftIcon={<Code2 size={13} />}
                      >
                        {showOutput ? 'Hide output' : 'Show output'}
                      </Button>
                      <Link
                        to={`/pipeline?doc=${activeCase.documentId}`}
                        className="inline-flex h-8 items-center rounded-md border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        Pipeline
                      </Link>
                    </div>
                  }
                  bodyClassName="divide-y divide-slate-100 p-0"
                >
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

                  {showOutput && (
                    <div className="bg-slate-900 p-3">
                      <pre className="max-h-64 overflow-auto text-[10.5px] leading-relaxed text-slate-100">
                        {JSON.stringify(activeCase, null, 2)}
                      </pre>
                    </div>
                  )}

                  {activeCase.flags.map((flag) => {
                    const revMeta = reviewBadgeMeta(flag.reviewStatus);
                    const isResolved = flag.reviewStatus === 'approved' || flag.reviewStatus === 'corrected';
                    const isBusy = busyFieldKey === flag.fieldId;
                    const isConfirming = confirmApproveKey === flag.fieldId;
                    const isEditing = editingFieldKey === flag.fieldId;

                    return (
                      <div key={flag.id} className="p-4">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <p className="text-[12.5px] font-semibold text-slate-900">{flag.fieldLabel}</p>
                              <Badge className={revMeta.className}>{revMeta.label}</Badge>
                              {!isResolved && <Badge className={priorityMeta[flag.severity]}>{flag.severity}</Badge>}
                              {flag.isRequired && (
                                <Badge className="border-slate-200 bg-slate-100 text-slate-600">Required</Badge>
                              )}
                              <span className="text-[11px] tabular-nums text-slate-500">
                                {flag.confidence.toFixed(1)}%
                              </span>
                              <span className="text-[10.5px] text-slate-400">
                                Page {flag.page ?? 1}
                                {flag.regionId ? ` · Region ${flag.regionId}` : ''}
                              </span>
                            </div>

                            <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] text-slate-700">
                              <p>
                                Current value:{' '}
                                <span className="font-semibold text-slate-900">{flag.extractedValue}</span>
                              </p>
                              {flag.originalValue && flag.originalValue !== flag.extractedValue && (
                                <p className="text-slate-500">
                                  Original AI value:{' '}
                                  <span className="font-medium line-through">{flag.originalValue}</span>
                                </p>
                              )}
                              {flag.suggestedValue && (
                                <p className="text-blue-700">
                                  Suggested: <span className="font-semibold">{flag.suggestedValue}</span>
                                </p>
                              )}
                            </div>

                            <p className="mt-1 text-[11.5px] font-medium text-slate-700">
                              Reason: <span className="font-normal text-slate-600">{flag.reasonForReview ?? flag.issue}</span>
                            </p>

                            {flag.reviewedAt && (
                              <p className="mt-1 text-[10.5px] text-slate-500">
                                Reviewed by <span className="font-semibold">{flag.reviewedByName ?? 'Reviewer'}</span> ·{' '}
                                {formatDateTime(flag.reviewedAt)}
                                {flag.correctionReason ? ` · "${flag.correctionReason}"` : ''}
                              </p>
                            )}

                            {flag.evidence.length > 0 && (
                              <div className="mt-2 space-y-1">
                                {flag.evidence.map((ev, i) => (
                                  <p key={i} className="rounded bg-slate-50 px-2.5 py-1.5 text-[11px] text-slate-600">
                                    <span className="font-semibold">{ev.label}</span> ({ev.reference}): {ev.snippet}
                                  </p>
                                ))}
                              </div>
                            )}
                          </div>

                          <div className="flex shrink-0 items-center gap-1.5">
                            {flag.reviewStatus !== 'approved' && (
                              <Button
                                variant="outline"
                                size="sm"
                                disabled={isBusy || submitting}
                                onClick={() => {
                                  setEditingFieldKey(null);
                                  setConfirmApproveKey(isConfirming ? null : flag.fieldId);
                                  setApproveNote('');
                                }}
                                leftIcon={<Check size={12} />}
                                className="border-emerald-200 text-emerald-700 hover:bg-emerald-50"
                              >
                                Approve
                              </Button>
                            )}
                            <Button
                              variant="outline"
                              size="sm"
                              disabled={isBusy || submitting}
                              onClick={() => handleStartCorrect(flag)}
                              leftIcon={<Edit3 size={12} />}
                            >
                              Correct
                            </Button>
                          </div>
                        </div>

                        {isConfirming && (
                          <div className="mt-3 space-y-2 rounded-md border border-emerald-200 bg-emerald-50/60 p-3">
                            <p className="text-[11.5px] font-semibold text-emerald-900">
                              Confirm approval of "{flag.extractedValue}" for {flag.fieldLabel}?
                            </p>
                            <input
                              value={approveNote}
                              onChange={(e) => setApproveNote(e.target.value)}
                              placeholder="Optional reviewer note…"
                              className="input h-8 w-full bg-white text-[12px]"
                            />
                            <div className="flex items-center gap-2">
                              <Button
                                variant="primary"
                                size="sm"
                                disabled={isBusy}
                                onClick={() => void handleApproveField(flag)}
                                leftIcon={isBusy ? <Loader2 size={12} className="animate-spin" /> : <Check size={12} />}
                              >
                                Confirm approval
                              </Button>
                              <Button
                                variant="outline"
                                size="sm"
                                disabled={isBusy}
                                onClick={() => setConfirmApproveKey(null)}
                              >
                                Cancel
                              </Button>
                            </div>
                          </div>
                        )}

                        {isEditing && (
                          <div className="mt-3 space-y-2 rounded-md border border-blue-200 bg-blue-50/60 p-3">
                            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                              <div>
                                <label className="mb-1 block text-[10.5px] font-semibold text-slate-700">
                                  Corrected value
                                </label>
                                <input
                                  value={editValue}
                                  onChange={(e) => setEditValue(e.target.value)}
                                  placeholder="Enter corrected value"
                                  className="input h-8 w-full bg-white text-[12px]"
                                />
                              </div>
                              <div>
                                <label className="mb-1 block text-[10.5px] font-semibold text-slate-700">
                                  Correction reason (required)
                                </label>
                                <input
                                  value={editReason}
                                  onChange={(e) => {
                                    setEditReason(e.target.value);
                                    if (editError) setEditError('');
                                  }}
                                  placeholder="e.g. Verified against page 1 scan"
                                  className="input h-8 w-full bg-white text-[12px]"
                                />
                              </div>
                            </div>
                            {editError && <p className="text-[11px] text-red-600">{editError}</p>}
                            <div className="flex items-center gap-2">
                              <Button
                                variant="primary"
                                size="sm"
                                disabled={isBusy}
                                onClick={() => void handleSaveCorrection(flag)}
                                leftIcon={isBusy ? <Loader2 size={12} className="animate-spin" /> : <Check size={12} />}
                              >
                                Save correction
                              </Button>
                              <Button
                                variant="outline"
                                size="sm"
                                disabled={isBusy}
                                onClick={() => setEditingFieldKey(null)}
                              >
                                Cancel
                              </Button>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </Card>

                <Card title="Final verification & document decision" bodyClassName="space-y-3 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-[11.5px]">
                    <span className="text-slate-700">
                      Review progress: <span className="font-semibold">{resolvedCount} / {totalFlagged}</span> resolved
                      {unresolvedCount > 0 ? ` · ${unresolvedCount} unresolved` : ' · Ready for final verification'}
                    </span>
                    <Button
                      variant="primary"
                      size="sm"
                      disabled={submitting || !activeCase.canFinalizeApproval}
                      onClick={() => void handleFinalize()}
                      leftIcon={submitting ? <Loader2 size={13} className="animate-spin" /> : <ShieldCheck size={13} />}
                    >
                      Run final verification
                    </Button>
                  </div>

                  <textarea
                    value={comment}
                    onChange={(e) => {
                      setComment(e.target.value);
                      if (commentError) setCommentError('');
                    }}
                    rows={2}
                    placeholder="Add document-level notes (required when rejecting)…"
                    className="w-full rounded-md border border-slate-200 px-3 py-2 text-[12px] text-slate-800 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/15"
                  />
                  {commentError && <p className="text-[11.5px] text-red-600">{commentError}</p>}
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={submitting}
                      onClick={() => void handleDecision('approved')}
                      leftIcon={submitting ? <Loader2 size={13} className="animate-spin" /> : <ThumbsUp size={13} />}
                    >
                      Approve all &amp; verify
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={submitting}
                      onClick={() => void handleDecision('rejected')}
                      leftIcon={<ThumbsDown size={13} />}
                      className="border-red-200 text-red-600 hover:bg-red-50"
                    >
                      Reject document
                    </Button>
                  </div>
                </Card>

                {decisionList.length > 0 && (
                  <Card title="Recent decisions" bodyClassName="divide-y divide-slate-100 p-0">
                    {decisionList.slice(0, 5).map((dec) => (
                      <div key={`${dec.documentId}-${dec.decidedAt}`} className="flex items-start justify-between gap-3 px-4 py-2.5 text-[11.5px]">
                        <div>
                          <p className="font-semibold text-slate-800">
                            {docById.get(dec.documentId)?.name ?? dec.documentId} —{' '}
                            <span className={dec.decision === 'approved' ? 'text-emerald-700' : 'text-red-700'}>
                              {dec.decision}
                            </span>
                          </p>
                          <p className="text-slate-500">{dec.comments}</p>
                        </div>
                        <span className="shrink-0 text-[10.5px] text-slate-400">
                          {dec.reviewer} · {formatDateTime(dec.decidedAt)}
                        </span>
                      </div>
                    ))}
                  </Card>
                )}
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
