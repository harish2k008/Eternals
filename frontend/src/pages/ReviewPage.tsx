import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  Clock,
  FileSearch,
  FileText,
  History,
  Info,
  MessageSquare,
  Search,
  ThumbsDown,
  ThumbsUp,
  UserCheck,
  X,
} from 'lucide-react';
import type { ReviewFlag, ReviewHistoryItem, ReviewPriority } from '../types';
import { buildReviewQueue } from '../data/reviews';
import { useApp } from '../hooks/useApp';
import { Card } from '../components/common/Card';
import { Badge } from '../components/common/Badge';
import { Button } from '../components/common/Button';
import { EmptyState } from '../components/common/EmptyState';
import { DocumentTypeIcon } from '../components/common/DocumentTypeIcon';
import { cn } from '../utils/cn';
import { formatNumber, formatRelativeTime, formatShortDate } from '../utils/format';
import { priorityMeta } from '../utils/status';

type PriorityFilter = 'All' | ReviewPriority;

const linkButtonClass =
  'inline-flex h-8 items-center justify-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 shadow-[0_1px_2px_rgba(15,23,42,0.03)] transition hover:border-slate-300 hover:bg-slate-50';

const quickComments = [
  'Values verified against source evidence.',
  'Reference record is correct. Approve the extracted value.',
  'Request a corrected source document.',
];

function flagIconClass(severity: ReviewPriority) {
  if (severity === 'High') return 'border-red-200 bg-red-50 text-red-600';
  if (severity === 'Medium') return 'border-amber-200 bg-amber-50 text-amber-600';
  return 'border-slate-200 bg-slate-50 text-slate-500';
}

interface HistoryDisplayItem extends ReviewHistoryItem {
  tone: 'info' | 'done' | 'failed';
}

export default function ReviewPage() {
  const { documents, decisions, submitReview } = useApp();
  const [searchParams, setSearchParams] = useSearchParams();
  const docParam = searchParams.get('doc');

  const queue = useMemo(() => buildReviewQueue(documents, decisions), [documents, decisions]);
  const docById = useMemo(() => new Map(documents.map((doc) => [doc.id, doc])), [documents]);

  const [search, setSearch] = useState('');
  const [priorityFilter, setPriorityFilter] = useState<PriorityFilter>('All');
  const [selectedDocId, setSelectedDocId] = useState<string | null>(docParam);
  const [selectedFlagId, setSelectedFlagId] = useState<string | null>(null);
  const [comment, setComment] = useState('');
  const [commentError, setCommentError] = useState('');

  const filteredQueue = useMemo(() => {
    const query = search.trim().toLowerCase();
    return queue.filter((item) => {
      if (priorityFilter !== 'All' && item.priority !== priorityFilter) return false;
      if (!query) return true;
      const doc = docById.get(item.documentId);
      return (
        (doc?.name ?? '').toLowerCase().includes(query) ||
        (doc?.id ?? '').toLowerCase().includes(query) ||
        (doc?.vendor ?? '').toLowerCase().includes(query) ||
        item.flags.some((flag) => flag.fieldLabel.toLowerCase().includes(query))
      );
    });
  }, [queue, priorityFilter, search, docById]);

  useEffect(() => {
    if (queue.length === 0) {
      if (selectedDocId !== null) setSelectedDocId(null);
      return;
    }
    if (selectedDocId && queue.some((item) => item.documentId === selectedDocId)) return;
    const preferred = docParam && queue.some((item) => item.documentId === docParam) ? docParam : null;
    const next = preferred ?? filteredQueue[0]?.documentId ?? queue[0].documentId;
    setSelectedDocId(next);
  }, [queue, filteredQueue, selectedDocId, docParam]);

  const activeCase = selectedDocId
    ? queue.find((item) => item.documentId === selectedDocId) ?? null
    : null;
  const activeDoc = activeCase ? docById.get(activeCase.documentId) ?? null : null;

  useEffect(() => {
    if (!activeCase) {
      setSelectedFlagId(null);
      return;
    }
    setSelectedFlagId(activeCase.flags[0]?.id ?? null);
    setComment('');
    setCommentError('');
    // Only reset reviewer inputs when the active review case changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeCase?.documentId]);

  const selectedFlag: ReviewFlag | null = activeCase
    ? activeCase.flags.find((flag) => flag.id === selectedFlagId) ?? activeCase.flags[0] ?? null
    : null;

  const decisionList = useMemo(
    () =>
      Object.values(decisions).sort(
        (a, b) => new Date(b.decidedAt).getTime() - new Date(a.decidedAt).getTime(),
      ),
    [decisions],
  );
  const approvedCount = decisionList.filter((item) => item.decision === 'approved').length;
  const rejectedCount = decisionList.filter((item) => item.decision === 'rejected').length;
  const highPriorityCount = queue.filter((item) => item.priority === 'High').length;
  const hasQueueFilters = search.trim() !== '' || priorityFilter !== 'All';

  const selectCase = (documentId: string) => {
    setSelectedDocId(documentId);
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.set('doc', documentId);
        return next;
      },
      { replace: true },
    );
  };

  const clearQueueFilters = () => {
    setSearch('');
    setPriorityFilter('All');
  };

  const handleDecision = (decision: 'approved' | 'rejected') => {
    if (!activeCase || !activeDoc) return;
    const trimmed = comment.trim();
    if (decision === 'rejected' && !trimmed) {
      setCommentError('Add a reviewer comment before rejecting this document.');
      return;
    }
    const finalComment = trimmed || 'Flagged fields verified against source evidence.';
    const remainingFiltered = filteredQueue.filter(
      (item) => item.documentId !== activeCase.documentId,
    );
    const nextId =
      remainingFiltered[0]?.documentId ??
      queue.find((item) => item.documentId !== activeCase.documentId)?.documentId ??
      null;

    submitReview(activeCase.documentId, decision, finalComment);
    setSelectedDocId(nextId);
    setSelectedFlagId(null);
    setComment('');
    setCommentError('');
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (next.get('doc') === activeCase.documentId) next.delete('doc');
        return next;
      },
      { replace: true },
    );
  };

  const historyItems: HistoryDisplayItem[] = activeCase
    ? [
        ...activeCase.history.map((item, index) => ({
          ...item,
          tone: (index === activeCase.history.length - 1 ? 'info' : 'done') as HistoryDisplayItem['tone'],
        })),
      ]
    : [];

  const summaryTiles = [
    {
      label: 'Awaiting review',
      value: queue.length,
      hint: 'Open cases in the queue',
      icon: UserCheck,
      tile: 'border-amber-100 bg-amber-50 text-amber-600',
    },
    {
      label: 'High priority',
      value: highPriorityCount,
      hint: 'Conflicts and low-confidence fields',
      icon: AlertTriangle,
      tile: 'border-red-100 bg-red-50 text-red-600',
    },
    {
      label: 'Approved in this session',
      value: approvedCount,
      hint: 'Moved to verified documents',
      icon: ThumbsUp,
      tile: 'border-emerald-100 bg-emerald-50 text-emerald-600',
    },
    {
      label: 'Rejected in this session',
      value: rejectedCount,
      hint: 'Moved to failed validations',
      icon: ThumbsDown,
      tile: 'border-slate-200 bg-slate-50 text-slate-600',
    },
  ];

  return (
    <div className="space-y-3.5">
      <section className="grid grid-cols-2 gap-3.5 xl:grid-cols-4" aria-label="Review summary">
        {summaryTiles.map((item) => {
          const Icon = item.icon;
          return (
            <article key={item.label} className="card flex items-start justify-between gap-3 p-3.5">
              <div className="min-w-0">
                <p className="text-[10.5px] font-semibold uppercase tracking-[0.055em] text-slate-500">
                  {item.label}
                </p>
                <p className="mt-1.5 text-[24px] font-bold leading-none tracking-[-0.03em] text-slate-900 tabular-nums">
                  {formatNumber(item.value)}
                </p>
                <p className="mt-2 text-[10.5px] leading-snug text-slate-500">{item.hint}</p>
              </div>
              <span
                className={cn(
                  'flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border',
                  item.tile,
                )}
              >
                <Icon size={16} />
              </span>
            </article>
          );
        })}
      </section>

      <div className="grid grid-cols-1 gap-3.5 xl:grid-cols-12">
        <div className="min-w-0 space-y-3.5 xl:col-span-4">
          <Card
            title="Review queue"
            subtitle={`${formatNumber(queue.length)} document${queue.length === 1 ? '' : 's'} awaiting human intervention`}
            actions={
              <Badge
                className="border-amber-200 bg-amber-50 text-amber-700"
                dotClassName="bg-amber-500"
              >
                {filteredQueue.length} shown
              </Badge>
            }
            bodyClassName="p-0"
            footer={
              <>
                <span>Cases are generated from synthetic demo documents.</span>
                <span className="font-medium text-slate-400">Local state</span>
              </>
            }
          >
            <div className="space-y-2 border-b border-slate-100 px-3.5 py-3">
              <div className="relative">
                <Search
                  size={14}
                  className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
                />
                <input
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="Search cases, vendors, fields..."
                  aria-label="Search review queue"
                  className="input h-8 pl-8 pr-8 text-[12px]"
                />
                {search && (
                  <button
                    type="button"
                    onClick={() => setSearch('')}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
                    aria-label="Clear queue search"
                  >
                    <X size={13} />
                  </button>
                )}
              </div>
              <div className="flex items-center gap-2">
                <div className="relative flex-1">
                  <select
                    value={priorityFilter}
                    onChange={(event) => setPriorityFilter(event.target.value as PriorityFilter)}
                    aria-label="Filter queue by priority"
                    className="select h-8 pr-8 text-[12px]"
                  >
                    <option value="All">All priorities</option>
                    <option value="High">High priority</option>
                    <option value="Medium">Medium priority</option>
                    <option value="Low">Low priority</option>
                  </select>
                  <ChevronDown
                    size={13}
                    className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400"
                  />
                </div>
                {hasQueueFilters && (
                  <Button variant="ghost" size="sm" onClick={clearQueueFilters} leftIcon={<X size={12} />}>
                    Clear
                  </Button>
                )}
              </div>
            </div>

            {filteredQueue.length === 0 ? (
              queue.length === 0 ? (
                <EmptyState
                  icon={CheckCircle2}
                  title="Review queue cleared"
                  description="There are no documents waiting for human review. New exceptions will appear here automatically."
                  className="py-10"
                />
              ) : (
                <EmptyState
                  icon={FileSearch}
                  title="No cases match these filters"
                  description="Try a different document, vendor or flagged field, or clear the queue filters."
                  action={
                    <Button variant="outline" size="sm" onClick={clearQueueFilters}>
                      Clear filters
                    </Button>
                  }
                  className="py-10"
                />
              )
            ) : (
              <ul className="max-h-[560px] overflow-y-auto">
                {filteredQueue.map((item) => {
                  const doc = docById.get(item.documentId);
                  const active = item.documentId === selectedDocId;
                  return (
                    <li key={item.documentId} className="border-b border-slate-100 last:border-b-0">
                      <button
                        type="button"
                        onClick={() => selectCase(item.documentId)}
                        className={cn(
                          'relative flex w-full items-start gap-2.5 px-3.5 py-2.5 text-left transition',
                          active ? 'bg-blue-50/70' : 'hover:bg-slate-50/80',
                        )}
                        aria-current={active ? 'true' : undefined}
                      >
                        {active && (
                          <span className="absolute inset-y-0 left-0 w-[3px] bg-blue-600" />
                        )}
                        <DocumentTypeIcon type={doc?.type ?? 'Other'} size="sm" className="mt-0.5" />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-start justify-between gap-2">
                            <p
                              className={cn(
                                'truncate text-[12px] font-semibold',
                                active ? 'text-blue-900' : 'text-slate-800',
                              )}
                            >
                              {doc?.name ?? item.documentId}
                            </p>
                            <span className="shrink-0 text-[10px] text-slate-400">
                              {formatRelativeTime(item.submittedAt)}
                            </span>
                          </div>
                          <p className="mt-0.5 truncate text-[10.5px] text-slate-500">
                            {doc?.type ?? 'Document'} · {doc?.vendor ?? 'Unassigned vendor'}
                          </p>
                          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                            <Badge className={priorityMeta[item.priority]}>{item.priority} priority</Badge>
                            <span className="inline-flex items-center gap-1 text-[10px] font-medium text-slate-500">
                              <AlertTriangle size={11} className="text-amber-500" />
                              {item.flags.length} flagged field{item.flags.length === 1 ? '' : 's'}
                            </span>
                          </div>
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>

          {decisionList.length > 0 && (
            <Card
              title="Recent decisions"
              subtitle="Review history from this session"
              actions={
                <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] font-medium text-slate-500">
                  <History size={11} />
                  {decisionList.length} total
                </span>
              }
              bodyClassName="px-3.5 pb-2 pt-2"
            >
              <ul className="divide-y divide-slate-100">
                {decisionList.slice(0, 5).map((decision) => {
                  const doc = docById.get(decision.documentId);
                  const approved = decision.decision === 'approved';
                  return (
                    <li key={decision.documentId} className="flex items-start gap-2.5 py-2.5 first:pt-1 last:pb-1">
                      <span
                        className={cn(
                          'mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md border',
                          approved
                            ? 'border-emerald-100 bg-emerald-50 text-emerald-600'
                            : 'border-red-100 bg-red-50 text-red-600',
                        )}
                      >
                        {approved ? <ThumbsUp size={13} /> : <ThumbsDown size={13} />}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-baseline justify-between gap-2">
                          <p className="truncate text-[11.5px] font-semibold text-slate-800">
                            {doc?.name ?? decision.documentId}
                          </p>
                          <span className="shrink-0 text-[10px] text-slate-400">
                            {formatRelativeTime(decision.decidedAt)}
                          </span>
                        </div>
                        <p
                          className={cn(
                            'mt-0.5 text-[10.5px] font-medium',
                            approved ? 'text-emerald-700' : 'text-red-700',
                          )}
                        >
                          {approved ? 'Approved and verified' : 'Rejected'}
                        </p>
                        <p className="mt-0.5 line-clamp-2 text-[10.5px] leading-snug text-slate-500">
                          “{decision.comments}”
                        </p>
                        <p className="mt-0.5 text-[10px] text-slate-400">
                          {decision.reviewer} · {formatShortDate(decision.decidedAt)}
                        </p>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </Card>
          )}
        </div>

        <div className="min-w-0 xl:col-span-8">
          {!activeCase || !activeDoc || !selectedFlag ? (
            <Card bodyClassName="p-0">
              <EmptyState
                icon={CheckCircle2}
                title={queue.length === 0 ? 'No documents need review' : 'Select a case from the queue'}
                description={
                  queue.length === 0
                    ? 'Every flagged field has been resolved in this demo workspace. Approved documents are now verified; rejected documents moved to failed validations.'
                    : 'Pick a document from the review queue to inspect its flagged fields, source evidence and reviewer actions.'
                }
                className="py-16"
                action={
                  <div className="flex flex-wrap justify-center gap-2">
                    <Link to="/documents" className={linkButtonClass}>
                      Open documents
                    </Link>
                    <Link
                      to="/validation"
                      className="inline-flex h-8 items-center justify-center rounded-md bg-ink px-3 text-xs font-semibold text-white transition hover:bg-slate-800"
                    >
                      Compare documents
                    </Link>
                  </div>
                }
              />
            </Card>
          ) : (
            <Card bodyClassName="p-0">
              <div className="flex flex-col gap-3 border-b border-slate-100 px-4 py-3.5 lg:flex-row lg:items-start lg:justify-between">
                <div className="flex min-w-0 items-start gap-3">
                  <DocumentTypeIcon type={activeDoc.type} size="lg" />
                  <div className="min-w-0">
                    <h2 className="truncate text-[15px] font-semibold leading-snug tracking-[-0.01em] text-slate-900">
                      {activeDoc.name}
                    </h2>
                    <p className="mt-0.5 text-[11.5px] text-slate-500">
                      {activeDoc.type} · {activeDoc.id} · {activeDoc.vendor ?? 'Unassigned vendor'}
                    </p>
                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                      <Badge className={priorityMeta[activeCase.priority]}>
                        {activeCase.priority} priority
                      </Badge>
                      <span className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10.5px] font-semibold text-amber-700">
                        <AlertTriangle size={11} />
                        {activeCase.flags.length} flagged field{activeCase.flags.length === 1 ? '' : 's'}
                      </span>
                      <span className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10.5px] font-medium text-slate-500">
                        <Clock size={11} />
                        Submitted {formatRelativeTime(activeCase.submittedAt)}
                      </span>
                    </div>
                  </div>
                </div>
                <div className="flex shrink-0 flex-wrap items-center gap-2">
                  <Link to={`/documents?doc=${activeDoc.id}`} className={linkButtonClass}>
                    <FileText size={13} />
                    Source details
                  </Link>
                  <Link to={`/extraction?doc=${activeDoc.id}`} className={linkButtonClass}>
                    <FileSearch size={13} />
                    Extraction
                  </Link>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 px-4 py-4 lg:grid-cols-12">
                <div className="min-w-0 space-y-4 lg:col-span-5">
                  <div>
                    <div className="mb-2 flex items-center justify-between gap-2">
                      <h3 className="text-[11px] font-semibold uppercase tracking-[0.08em] text-slate-500">
                        Flagged fields
                      </h3>
                      <span className="text-[10.5px] text-slate-400">
                        Select a field to inspect
                      </span>
                    </div>
                    <div className="space-y-1.5">
                      {activeCase.flags.map((flag, index) => {
                        const active = flag.id === selectedFlag.id;
                        return (
                          <button
                            key={flag.id}
                            type="button"
                            onClick={() => {
                              setSelectedFlagId(flag.id);
                              setCommentError('');
                            }}
                            aria-pressed={active}
                            className={cn(
                              'w-full rounded-lg border p-2.5 text-left transition',
                              active
                                ? 'border-blue-300 bg-blue-50/60 ring-1 ring-blue-500/10'
                                : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50',
                            )}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <p className="text-[9.5px] font-semibold uppercase tracking-[0.08em] text-slate-400">
                                  Field {String(index + 1).padStart(2, '0')} · {flag.fieldId}
                                </p>
                                <p className="mt-0.5 text-[12px] font-semibold text-slate-800">
                                  {flag.fieldLabel}
                                </p>
                              </div>
                              <Badge className={priorityMeta[flag.severity]}>{flag.severity}</Badge>
                            </div>
                            <div className="mt-1.5 grid grid-cols-2 gap-2 text-[10.5px]">
                              <div className="min-w-0">
                                <p className="text-slate-400">Extracted</p>
                                <p className="mt-0.5 truncate font-semibold text-slate-700" title={flag.extractedValue}>
                                  {flag.extractedValue}
                                </p>
                              </div>
                              <div className="min-w-0">
                                <p className="text-slate-400">Confidence</p>
                                <p
                                  className={cn(
                                    'mt-0.5 font-semibold tabular-nums',
                                    flag.confidence >= 85 ? 'text-amber-700' : 'text-red-700',
                                  )}
                                >
                                  {flag.confidence.toFixed(1)}%
                                </p>
                              </div>
                            </div>
                            <p className="mt-1.5 line-clamp-1 text-[10.5px] text-slate-500">{flag.issue}</p>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div>
                    <div className="mb-2 flex items-center gap-1.5">
                      <FileText size={13} className="text-slate-400" />
                      <h3 className="text-[11px] font-semibold uppercase tracking-[0.08em] text-slate-500">
                        Source evidence
                      </h3>
                    </div>
                    <div className="space-y-2">
                      {selectedFlag.evidence.map((evidence) => (
                        <div
                          key={`${evidence.label}-${evidence.documentName}`}
                          className="rounded-lg border border-slate-200 bg-slate-50/70 p-2.5"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <p className="text-[9.5px] font-semibold uppercase tracking-[0.08em] text-slate-400">
                              {evidence.label}
                            </p>
                            <span className="shrink-0 rounded border border-slate-200 bg-white px-1.5 py-0.5 text-[9.5px] font-medium text-slate-500">
                              {evidence.reference}
                            </span>
                          </div>
                          <p className="mt-1.5 flex items-center gap-1.5 truncate text-[11px] font-semibold text-slate-700">
                            <FileText size={12} className="shrink-0 text-slate-400" />
                            {evidence.documentName}
                          </p>
                          <blockquote className="mt-1.5 rounded-md border-l-2 border-slate-300 bg-white px-2.5 py-1.5 font-mono text-[10.5px] leading-relaxed text-slate-600">
                            {evidence.snippet}
                          </blockquote>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="min-w-0 space-y-3.5 lg:col-span-7">
                  <div className="rounded-lg border border-slate-200">
                    <div className="border-b border-slate-100 px-3.5 py-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h3 className="flex items-center gap-1.5 text-[12.5px] font-semibold text-slate-800">
                          <span
                            className={cn(
                              'flex h-6 w-6 items-center justify-center rounded-md border',
                              flagIconClass(selectedFlag.severity),
                            )}
                          >
                            <AlertTriangle size={13} />
                          </span>
                          Mismatch explanation
                        </h3>
                        <span className="text-[10.5px] font-medium text-slate-400">
                          {selectedFlag.fieldLabel} · Region {selectedFlag.evidence[0]?.reference.split('·').pop()?.trim() ?? '—'}
                        </span>
                      </div>
                    </div>
                    <div className="px-3.5 py-3">
                      <p className="text-[12px] leading-relaxed text-slate-600">
                        {selectedFlag.explanation}
                      </p>

                      <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
                        <div className="rounded-lg border border-red-200 bg-red-50/70 p-3">
                          <p className="text-[10px] font-semibold uppercase tracking-[0.07em] text-red-600/90">
                            Extracted value
                          </p>
                          <p className="mt-1 break-words text-[13.5px] font-bold leading-snug text-red-900">
                            {selectedFlag.extractedValue}
                          </p>
                          <p className="mt-1 text-[10.5px] text-red-700/80">
                            Confidence {selectedFlag.confidence.toFixed(1)}% · from {activeDoc.name}
                          </p>
                        </div>
                        {selectedFlag.suggestedValue ? (
                          <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 p-3">
                            <p className="text-[10px] font-semibold uppercase tracking-[0.07em] text-emerald-700">
                              Expected / suggested value
                            </p>
                            <p className="mt-1 break-words text-[13.5px] font-bold leading-snug text-emerald-900">
                              {selectedFlag.suggestedValue}
                            </p>
                            <p className="mt-1 text-[10.5px] text-emerald-800/80">
                              From {selectedFlag.evidence[1]?.documentName ?? 'reference record'}
                            </p>
                          </div>
                        ) : (
                          <div className="rounded-lg border border-amber-200 bg-amber-50/70 p-3">
                            <p className="text-[10px] font-semibold uppercase tracking-[0.07em] text-amber-700">
                              Manual confirmation required
                            </p>
                            <p className="mt-1 text-[12.5px] font-semibold leading-snug text-amber-900">
                              No corrected value is available
                            </p>
                            <p className="mt-1 text-[10.5px] leading-snug text-amber-800/80">
                              Compare the source snippet with the extracted value, then approve or
                              reject.
                            </p>
                          </div>
                        )}
                      </div>

                      <div className="mt-3 flex items-start gap-2 rounded-md border border-slate-200 bg-slate-50/70 px-3 py-2">
                        <Info size={14} className="mt-0.5 shrink-0 text-slate-400" />
                        <p className="text-[11px] leading-relaxed text-slate-600">
                          <span className="font-semibold text-slate-700">Why flagged:</span>{' '}
                          {selectedFlag.issue}
                        </p>
                      </div>
                    </div>
                  </div>

                  <div className="rounded-lg border border-slate-200">
                    <div className="border-b border-slate-100 px-3.5 py-2.5">
                      <h3 className="flex items-center gap-1.5 text-[12.5px] font-semibold text-slate-800">
                        <MessageSquare size={14} className="text-slate-400" />
                        Reviewer decision
                      </h3>
                      <p className="mt-0.5 text-[10.5px] text-slate-500">
                        Your decision updates the local demo workspace and activity feed.
                      </p>
                    </div>
                    <div className="px-3.5 py-3">
                      <label htmlFor="reviewer-comments" className="label">
                        Reviewer comments
                      </label>
                      <textarea
                        id="reviewer-comments"
                        rows={3}
                        value={comment}
                        onChange={(event) => {
                          setComment(event.target.value);
                          if (commentError) setCommentError('');
                        }}
                        placeholder="Explain your decision. A comment is required before rejecting."
                        className={cn(
                          'w-full resize-y rounded-md border bg-white px-3 py-2 text-[12.5px] leading-relaxed text-slate-800 shadow-[0_1px_2px_rgba(15,23,42,0.02)] transition placeholder:text-slate-400 focus:outline-none focus:ring-2',
                          commentError
                            ? 'border-red-300 focus:border-red-400 focus:ring-red-500/15'
                            : 'border-slate-200 focus:border-blue-500 focus:ring-blue-500/15',
                        )}
                      />
                      {commentError && (
                        <p className="mt-1.5 flex items-center gap-1.5 text-[11px] font-medium text-red-600">
                          <AlertTriangle size={12} />
                          {commentError}
                        </p>
                      )}

                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {quickComments.map((item) => (
                          <button
                            key={item}
                            type="button"
                            onClick={() => {
                              setComment(item);
                              setCommentError('');
                            }}
                            className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[10.5px] font-medium text-slate-600 transition hover:border-slate-300 hover:bg-white hover:text-slate-800"
                          >
                            {item}
                          </button>
                        ))}
                      </div>

                      <div className="mt-3.5 flex flex-col-reverse gap-2 border-t border-slate-100 pt-3 sm:flex-row sm:items-center sm:justify-between">
                        <p className="text-[10.5px] leading-snug text-slate-400">
                          Approving verifies the document. Rejecting moves it to failed validations.
                        </p>
                        <div className="flex shrink-0 items-center gap-2">
                          <Button
                            variant="danger-outline"
                            size="md"
                            onClick={() => handleDecision('rejected')}
                            leftIcon={<ThumbsDown size={14} />}
                            className="flex-1 sm:flex-none"
                          >
                            Reject
                          </Button>
                          <Button
                            variant="success"
                            size="md"
                            onClick={() => handleDecision('approved')}
                            leftIcon={<ThumbsUp size={14} />}
                            className="flex-1 sm:flex-none"
                          >
                            Approve &amp; verify
                          </Button>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              <div className="border-t border-slate-100 px-4 py-3.5">
                <div className="mb-2 flex items-center justify-between gap-2">
                  <h3 className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-slate-500">
                    <History size={13} className="text-slate-400" />
                    Review history
                  </h3>
                  <span className="text-[10.5px] text-slate-400">
                    {historyItems.length} event{historyItems.length === 1 ? '' : 's'}
                  </span>
                </div>
                <ol>
                  {historyItems.map((item, index) => {
                    const last = index === historyItems.length - 1;
                    return (
                      <li key={item.id} className="relative flex gap-3 pb-3 last:pb-0">
                        {!last && (
                          <span className="absolute left-[10px] top-[24px] h-[calc(100%-14px)] w-px bg-slate-200" />
                        )}
                        <span
                          className={cn(
                            'relative z-10 mt-0.5 flex h-[21px] w-[21px] shrink-0 items-center justify-center rounded-full border',
                            item.tone === 'done' && 'border-emerald-200 bg-emerald-50 text-emerald-600',
                            item.tone === 'info' && 'border-blue-200 bg-blue-50 text-blue-600',
                            item.tone === 'failed' && 'border-red-200 bg-red-50 text-red-600',
                          )}
                        >
                          <CheckCircle2 size={12} />
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
                            <p className="text-[11.5px] font-semibold text-slate-800">{item.action}</p>
                            <span className="text-[10px] text-slate-400">
                              {formatRelativeTime(item.timestamp)} · {formatShortDate(item.timestamp)}
                            </span>
                          </div>
                          <p className="mt-0.5 text-[10.5px] leading-snug text-slate-500">
                            {item.actor}
                            {item.note ? ` · ${item.note}` : ''}
                          </p>
                        </div>
                      </li>
                    );
                  })}
                </ol>
              </div>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
