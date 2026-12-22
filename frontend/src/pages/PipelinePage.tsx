import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  BadgeCheck,
  Check,
  ChevronDown,
  Clock,
  Download,
  FileSpreadsheet,
  Inbox,
  Loader2,
  Minus,
  RefreshCw,
  ScanText,
  ShieldCheck,
  UserCheck,
  XCircle,
} from 'lucide-react';
import type { DocumentPipelinePayload } from '../types';
import { useApp } from '../hooks/useApp';
import { documentsService } from '../services/documentsService';
import { Card } from '../components/common/Card';
import { Button } from '../components/common/Button';
import { Badge } from '../components/common/Badge';
import { EmptyState } from '../components/common/EmptyState';
import { DocumentTypeIcon } from '../components/common/DocumentTypeIcon';
import { cn } from '../utils/cn';
import { formatDateTime, formatDuration } from '../utils/format';
import {
  deriveDocumentNextStep,
  deriveSimplePipelineStages,
  type SimplePipelineStage,
  type SimpleStageStatus,
} from '../utils/workflow';

const STAGE_ICONS: Record<SimplePipelineStage['id'], typeof Inbox> = {
  received: Inbox,
  extracted: ScanText,
  validated: ShieldCheck,
  human_verification: UserCheck,
  final_verification: BadgeCheck,
};

const stageStatusMeta: Record<
  SimpleStageStatus,
  { label: string; badge: string; circle: string; connector: string; dot: string }
> = {
  completed: {
    label: 'Completed',
    badge: 'border-emerald-200 bg-emerald-50 text-emerald-700',
    circle: 'border-emerald-200 bg-emerald-50 text-emerald-600',
    connector: 'bg-emerald-200',
    dot: 'bg-emerald-500',
  },
  current: {
    label: 'In Progress',
    badge: 'border-zinc-300 bg-zinc-100 text-zinc-800',
    circle: 'border-zinc-900 bg-zinc-900 text-white',
    connector: 'bg-zinc-300',
    dot: 'bg-zinc-700',
  },
  warning: {
    label: 'Needs Review',
    badge: 'border-amber-200 bg-amber-50 text-amber-700',
    circle: 'border-amber-300 bg-amber-50 text-amber-600',
    connector: 'bg-amber-200',
    dot: 'bg-amber-500',
  },
  skipped: {
    label: 'Not Required',
    badge: 'border-slate-200 bg-slate-50 text-slate-500',
    circle: 'border-slate-200 bg-slate-50 text-slate-400',
    connector: 'bg-slate-200',
    dot: 'bg-slate-300',
  },
  failed: {
    label: 'Failed',
    badge: 'border-red-200 bg-red-50 text-red-700',
    circle: 'border-red-300 bg-red-50 text-red-600',
    connector: 'bg-red-200',
    dot: 'bg-red-500',
  },
  upcoming: {
    label: 'Upcoming',
    badge: 'border-slate-200 bg-slate-50 text-slate-500',
    circle: 'border-slate-200 bg-white text-slate-400',
    connector: 'bg-slate-200',
    dot: 'bg-slate-300',
  },
};

function StageStatusBadge({ status, label }: { status: SimpleStageStatus; label: string }) {
  const meta = stageStatusMeta[status];
  return (
    <Badge className={meta.badge} dotClassName={meta.dot}>
      {label}
    </Badge>
  );
}

const nextBadgeClasses = {
  info: 'border-slate-200 bg-slate-50 text-slate-700',
  warning: 'border-amber-200 bg-amber-50 text-amber-800',
  success: 'border-emerald-200 bg-emerald-50 text-emerald-800',
  danger: 'border-red-200 bg-red-50 text-red-800',
} as const;

export default function PipelinePage() {
  const { documents, refreshDocuments, refreshActivities, toast } = useApp();
  const [searchParams, setSearchParams] = useSearchParams();
  const docParam = searchParams.get('doc');

  const selectedDoc = useMemo(
    () => documents.find((doc) => doc.id === docParam) ?? documents[0] ?? null,
    [documents, docParam],
  );
  const selectedDocId = selectedDoc?.id ?? '';

  const [pipeline, setPipeline] = useState<DocumentPipelinePayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [actionBusy, setActionBusy] = useState(false);
  const [exportingFormat, setExportingFormat] = useState<'csv' | 'xlsx' | null>(null);
  const [showErrorDetails, setShowErrorDetails] = useState(false);
  const refreshingRef = useRef(false);

  const loadPipeline = useCallback(async (docId: string, silent = false) => {
    if (!docId) return;
    if (!silent) setLoading(true);
    try {
      const data = await documentsService.getPipeline(docId);
      setPipeline(data);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load document progress.');
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  const handleRefresh = useCallback(async () => {
    if (refreshingRef.current) return;
    refreshingRef.current = true;
    setRefreshing(true);
    try {
      const tasks: Promise<unknown>[] = [refreshDocuments(), refreshActivities()];
      if (selectedDocId) {
        tasks.push(
          documentsService.getPipeline(selectedDocId).then((data) => {
            setPipeline(data);
            setError(null);
          }),
        );
      }
      await Promise.all(tasks);
      toast('Document progress refreshed.', 'info');
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to refresh document progress.';
      setError(message);
      toast(message, 'error');
    } finally {
      refreshingRef.current = false;
      setRefreshing(false);
    }
  }, [selectedDocId, refreshDocuments, refreshActivities, toast]);

  useEffect(() => {
    if (!selectedDocId) {
      setPipeline(null);
      return;
    }
    setShowErrorDetails(false);
    void loadPipeline(selectedDocId);
  }, [selectedDocId, loadPipeline]);

  // Refresh quietly while this document is still in progress.
  const isJobRunning = pipeline?.job?.status === 'queued' || pipeline?.job?.status === 'processing';
  useEffect(() => {
    if (!selectedDocId || !isJobRunning) return;
    const timer = window.setInterval(() => {
      void loadPipeline(selectedDocId, true);
      void refreshDocuments().catch(() => undefined);
    }, 2000);
    return () => window.clearInterval(timer);
  }, [selectedDocId, isJobRunning, loadPipeline, refreshDocuments]);

  const handleRetry = async () => {
    if (!pipeline?.job || actionBusy) return;
    setActionBusy(true);
    try {
      await documentsService.retryJob(pipeline.job.id);
      toast('Document queued to retry.', 'success');
      await Promise.all([loadPipeline(selectedDocId), refreshDocuments(), refreshActivities()]);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to retry this document.', 'error');
    } finally {
      setActionBusy(false);
    }
  };

  const handleExport = async (format: 'csv' | 'xlsx') => {
    if (!selectedDoc || exportingFormat) return;
    setExportingFormat(format);
    try {
      const safeBase = selectedDoc.name.replace(/\.[^/.]+$/, '');
      await documentsService.exportDocument(selectedDoc.id, format, `${safeBase}-verified.${format}`);
      toast(`Downloaded ${format.toUpperCase()} export.`, 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : `Unable to export ${format.toUpperCase()}.`, 'error');
    } finally {
      setExportingFormat(null);
    }
  };

  if (!selectedDoc) {
    return (
      <Card title="Document Progress">
        <EmptyState
          icon={Inbox}
          title="No documents available"
          description="Upload a document to track its progress through extraction, validation, and verification."
          action={
            <Link
              to="/upload"
              className="inline-flex h-8 items-center gap-1.5 rounded-md bg-ink px-3.5 text-xs font-semibold text-white transition hover:bg-slate-800"
            >
              Upload document
            </Link>
          }
        />
      </Card>
    );
  }

  const job = pipeline?.job ?? null;
  const stages = deriveSimplePipelineStages(selectedDoc, job);
  const nextStep = deriveDocumentNextStep(selectedDoc, job);
  const completedCount = stages.filter((s) => s.status === 'completed' || s.status === 'skipped').length;
  const progressPct =
    selectedDoc.workflowState === 'APPROVED' || selectedDoc.status === 'verified'
      ? 100
      : job?.progress ?? Math.round((completedCount / stages.length) * 100);
  const failedStage = stages.find((s) => s.status === 'failed');

  return (
    <div className="min-w-0">
      {/* Dossier Header Band */}
      <header className="border-b border-zinc-200 bg-surface px-5 py-5 sm:px-7">
        <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
          <div className="flex min-w-0 items-center gap-3">
            <DocumentTypeIcon type={selectedDoc.type} size="md" />
            <div className="min-w-0">
              <label
                htmlFor="pipeline-doc"
                className="block text-[10.5px] font-medium text-zinc-500"
              >
                Tracking document
              </label>
              <div className="relative mt-0.5">
                <select
                  id="pipeline-doc"
                  value={selectedDoc.id}
                  onChange={(e) => setSearchParams({ doc: e.target.value }, { replace: true })}
                  className="h-8 max-w-[280px] cursor-pointer appearance-none truncate rounded-[4px] border border-zinc-200 bg-white pl-2.5 pr-8 text-[12.5px] font-semibold text-zinc-900 hover:border-zinc-300 focus:border-zinc-900 sm:max-w-[400px]"
                >
                  {documents.map((doc) => (
                    <option key={doc.id} value={doc.id}>
                      {doc.name} · {doc.type}
                    </option>
                  ))}
                </select>
                <ChevronDown
                  size={13}
                  className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-400"
                />
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              disabled={refreshing || loading}
              onClick={() => void handleRefresh()}
              leftIcon={<RefreshCw size={13} className={cn((refreshing || loading) && 'animate-spin')} />}
            >
              {refreshing ? 'Refreshing…' : 'Refresh'}
            </Button>
            {nextStep.primaryAction.kind === 'retry' ? (
              <Button
                variant="primary"
                size="sm"
                disabled={actionBusy}
                onClick={() => void handleRetry()}
                leftIcon={actionBusy ? <Loader2 size={13} className="animate-spin" /> : <RefreshCw size={13} />}
              >
                {actionBusy ? 'Retrying…' : 'Retry'}
              </Button>
            ) : nextStep.primaryAction.to ? (
              <Link
                to={nextStep.primaryAction.to}
                className="inline-flex h-8 items-center gap-1.5 rounded-[4px] bg-zinc-900 px-3 text-[12px] font-medium text-white transition-colors hover:bg-zinc-800"
              >
                {nextStep.primaryAction.label}
                <ArrowRight size={13} />
              </Link>
            ) : null}
          </div>
        </div>

        <div className="mt-5 grid grid-cols-2 divide-y divide-zinc-200 border-t border-zinc-200 pt-4 sm:grid-cols-5 sm:divide-x sm:divide-y-0">
          <div className="py-1 sm:pr-4">
            <p className="text-[11px] font-medium text-zinc-500">Status</p>
            <p className="mt-0.5 text-[13px] font-semibold text-zinc-900">{nextStep.statusLabel}</p>
          </div>
          <div className="py-1 sm:px-4">
            <p className="text-[11px] font-medium text-zinc-500">Verification</p>
            <p className="mt-0.5 text-[13px] font-semibold text-zinc-900">
              {selectedDoc.workflowState === 'APPROVED'
                ? selectedDoc.humanReviewRequired
                  ? 'Verified (Reviewed)'
                  : 'Verified'
                : selectedDoc.workflowState === 'PENDING_REVIEW'
                  ? 'Needs Review'
                  : selectedDoc.workflowState === 'REJECTED'
                    ? 'Rejected'
                    : selectedDoc.workflowState === 'VERIFICATION_FAILED'
                      ? 'Needs Correction'
                      : selectedDoc.status === 'failed'
                        ? 'Failed'
                        : 'In Progress'}
            </p>
          </div>
          <div className="py-1 sm:px-4">
            <p className="text-[11px] font-medium text-zinc-500">Progress</p>
            <p className="mt-0.5 font-mono text-[13px] font-semibold tabular-nums text-zinc-900">
              {progressPct}% ({completedCount}/{stages.length})
            </p>
          </div>
          <div className="py-1 sm:px-4">
            <p className="text-[11px] font-medium text-zinc-500">Uploaded</p>
            <p className="mt-0.5 font-mono text-[11.5px] text-zinc-700">
              {formatDateTime(selectedDoc.uploadedAt)}
            </p>
          </div>
          <div className="py-1 sm:pl-4">
            <p className="text-[11px] font-medium text-zinc-500">Duration</p>
            <p className="mt-0.5 font-mono text-[13px] font-semibold tabular-nums text-zinc-900">
              {job?.durationMs ? formatDuration(job.durationMs) : isJobRunning ? 'Running' : '—'}
            </p>
          </div>
        </div>

        <div className="mt-3.5 h-[3px] overflow-hidden rounded-full bg-zinc-200/80">
          <div
            className={cn(
              'h-full transition-all duration-300',
              selectedDoc.status === 'failed'
                ? 'bg-red-600'
                : selectedDoc.workflowState === 'APPROVED' || selectedDoc.status === 'verified'
                  ? 'bg-seal'
                  : selectedDoc.status === 'pending_review'
                    ? 'bg-amber-500'
                    : 'bg-zinc-900',
            )}
            style={{ width: `${Math.min(100, progressPct)}%` }}
          />
        </div>
      </header>

      {error && (
        <div className="mx-5 mt-4 rounded-[4px] border border-red-200 bg-red-50 px-3.5 py-2.5 text-[12px] text-red-800 sm:mx-7">
          {error}
        </div>
      )}

      {selectedDoc.status === 'failed' && (selectedDoc.errorMessage || job?.error) && (
        <div className="mx-5 mt-4 flex items-start justify-between gap-3 rounded-[4px] border border-red-200 bg-red-50 p-3.5 text-[12px] text-red-800 sm:mx-7">
          <div className="flex items-start gap-2.5">
            <XCircle size={16} className="mt-0.5 shrink-0 text-red-600" />
            <div>
              <p className="font-semibold">
                Unable to finish document{failedStage ? ` at ${failedStage.label}` : ''}
              </p>
              <p className="mt-0.5 text-red-700">{selectedDoc.errorMessage ?? job?.error}</p>
            </div>
          </div>
          {nextStep.canRetry && (
            <Button
              variant="outline"
              size="sm"
              disabled={actionBusy}
              onClick={() => void handleRetry()}
              className="shrink-0 border-red-200 bg-white text-red-700 hover:bg-red-100"
            >
              Retry
            </Button>
          )}
        </div>
      )}

      {/* Open Two-Pane Dossier */}
      <div className="grid grid-cols-1 xl:grid-cols-12">
        <section className="min-w-0 xl:col-span-8">
          <header className="border-b border-zinc-200 px-5 py-4 sm:px-7">
            <h2 className="section-heading">Verification stages</h2>
            <p className="mt-0.5 text-[11.5px] text-zinc-500">
              End-to-end progression from upload to verified export
            </p>
          </header>
          <ol className="divide-y divide-zinc-100">
            {stages.map((stage, index) => {
              const Icon = STAGE_ICONS[stage.id];
              const meta = stageStatusMeta[stage.status];
              const isLast = index === stages.length - 1;

              return (
                <li key={stage.id} className="relative px-5 py-5 sm:px-7">
                  {!isLast && (
                    <span
                      aria-hidden="true"
                      className={cn(
                        'absolute left-[35px] top-[52px] bottom-[-20px] w-px sm:left-[43px]',
                        meta.connector,
                      )}
                    />
                  )}
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="flex min-w-0 flex-1 items-start gap-3.5">
                      <span
                        className={cn(
                          'relative z-10 mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full border',
                          meta.circle,
                        )}
                      >
                        {stage.status === 'completed' ? (
                          <Check size={14} strokeWidth={2.5} />
                        ) : stage.status === 'failed' ? (
                          <XCircle size={14} />
                        ) : stage.status === 'warning' ? (
                          <AlertTriangle size={14} />
                        ) : stage.status === 'skipped' ? (
                          <Minus size={14} />
                        ) : (
                          <Icon size={14} />
                        )}
                      </span>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-[11px] text-zinc-400">
                            0{stage.order}
                          </span>
                          <p className="text-[13.5px] font-semibold text-zinc-900">
                            {stage.label}
                          </p>
                          <StageStatusBadge status={stage.status} label={stage.statusLabel} />
                        </div>
                        <p className="mt-1 text-[12px] text-zinc-500">{stage.description}</p>
                        {stage.status === 'failed' && selectedDoc.errorMessage && showErrorDetails && (
                          <p className="mt-2 rounded-[4px] border border-red-200 bg-red-50 px-3 py-2 font-mono text-[11px] text-red-800">
                            {selectedDoc.errorMessage}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-2 pl-11 sm:pl-0">
                      {stage.id === 'extracted' && stage.status === 'current' && (
                        <span className="inline-flex items-center gap-1.5 text-[11.5px] font-medium text-zinc-700">
                          <Loader2 size={12} className="animate-spin" />
                          Running
                        </span>
                      )}
                      {stage.status === 'failed' && selectedDoc.errorMessage && (
                        <button
                          type="button"
                          onClick={() => setShowErrorDetails((prev) => !prev)}
                          className="inline-flex h-7 items-center rounded-[4px] border border-red-200 bg-white px-2.5 text-[11px] font-medium text-red-700 hover:bg-red-50"
                        >
                          {showErrorDetails ? 'Hide error' : 'View error'}
                        </button>
                      )}
                      {stage.id === 'human_verification' &&
                        (stage.status === 'current' || stage.status === 'warning') && (
                          <Link
                            to={`/review?doc=${selectedDoc.id}`}
                            className="inline-flex h-7 items-center gap-1 rounded-[4px] bg-amber-600 px-2.5 text-[11px] font-medium text-white hover:bg-amber-700"
                          >
                            Review document
                            <ArrowRight size={11} />
                          </Link>
                        )}
                      {stage.id === 'final_verification' && stage.status === 'completed' && (
                        <>
                          <Link
                            to={`/extraction?doc=${selectedDoc.id}`}
                            className="inline-flex h-7 items-center gap-1 rounded-[4px] bg-zinc-900 px-2.5 text-[11px] font-medium text-white hover:bg-zinc-800"
                          >
                            Final results
                            <ArrowRight size={11} />
                          </Link>
                          <button
                            type="button"
                            disabled={exportingFormat !== null}
                            onClick={() => void handleExport('csv')}
                            className="inline-flex h-7 items-center gap-1 rounded-[4px] border border-zinc-200 bg-white px-2 text-[11px] font-medium text-zinc-700 hover:bg-surface disabled:opacity-50"
                          >
                            <Download size={11} />
                            CSV
                          </button>
                          <button
                            type="button"
                            disabled={exportingFormat !== null}
                            onClick={() => void handleExport('xlsx')}
                            className="inline-flex h-7 items-center gap-1 rounded-[4px] border border-zinc-200 bg-white px-2 text-[11px] font-medium text-zinc-700 hover:bg-surface disabled:opacity-50"
                          >
                            <FileSpreadsheet size={11} />
                            Excel
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                </li>
              );
            })}
          </ol>
        </section>

        {/* Right rail: Next steps + Document switcher */}
        <aside className="min-w-0 divide-y divide-zinc-200 border-t border-zinc-200 xl:col-span-4 xl:border-l xl:border-t-0">
          <section className="space-y-3.5 px-5 py-5 sm:px-6">
            <div className="flex items-center justify-between gap-2">
              <h2 className="section-heading">Recommended next step</h2>
              <Badge className={nextBadgeClasses[nextStep.tone]}>{nextStep.statusLabel}</Badge>
            </div>
            <div>
              <p className="text-[13px] font-semibold text-zinc-900">{nextStep.headline}</p>
              <p className="mt-1 text-[12px] leading-relaxed text-zinc-500">{nextStep.description}</p>
            </div>

            {nextStep.primaryAction.kind === 'retry' && (
              <Button
                variant="primary"
                size="sm"
                onClick={() => void handleRetry()}
                disabled={actionBusy}
                className="w-full"
                leftIcon={actionBusy ? <Loader2 size={13} className="animate-spin" /> : <RefreshCw size={13} />}
              >
                {actionBusy ? 'Retrying…' : 'Retry document'}
              </Button>
            )}

            {nextStep.primaryAction.to && nextStep.primaryAction.kind !== 'retry' && (
              <Link
                to={nextStep.primaryAction.to}
                className="flex h-8 w-full items-center justify-center gap-1.5 rounded-[4px] bg-zinc-900 text-[12px] font-medium text-white transition-colors hover:bg-zinc-800"
              >
                {nextStep.primaryAction.label}
                <ArrowRight size={13} />
              </Link>
            )}

            {nextStep.canExport && (
              <div className="grid grid-cols-2 gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={exportingFormat !== null}
                  onClick={() => void handleExport('csv')}
                  leftIcon={exportingFormat === 'csv' ? <Loader2 size={12} className="animate-spin" /> : <Download size={12} />}
                >
                  Export CSV
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={exportingFormat !== null}
                  onClick={() => void handleExport('xlsx')}
                  leftIcon={exportingFormat === 'xlsx' ? <Loader2 size={12} className="animate-spin" /> : <FileSpreadsheet size={12} />}
                >
                  Export Excel
                </Button>
              </div>
            )}

            {!nextStep.isReadyForFinal && selectedDoc.status !== 'processing' && selectedDoc.status !== 'failed' && (
              <p className="flex items-center gap-1.5 text-[11px] text-zinc-400">
                <Clock size={11.5} />
                Exports unlock once verification is complete.
              </p>
            )}
          </section>

          <section>
            <header className="px-5 py-3.5 sm:px-6">
              <h2 className="section-heading">All documents</h2>
              <p className="mt-0.5 text-[11.5px] text-zinc-500">Switch tracked dossier</p>
            </header>
            <ul className="divide-y divide-zinc-100 border-t border-zinc-100">
              {documents.slice(0, 8).map((doc) => {
                const step = deriveDocumentNextStep(doc);
                const isSelected = doc.id === selectedDoc.id;
                return (
                  <li
                    key={doc.id}
                    className={cn(
                      'px-5 py-3 text-[12px] transition-colors sm:px-6',
                      isSelected
                        ? 'bg-surface shadow-[inset_2px_0_0_#16a34a]'
                        : 'bg-white hover:bg-surface/60',
                    )}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => setSearchParams({ doc: doc.id }, { replace: true })}
                        className="min-w-0 truncate text-left font-medium text-zinc-900 hover:underline"
                        title={doc.name}
                      >
                        {doc.name}
                      </button>
                      <Badge className={cn('shrink-0 text-[10px]', nextBadgeClasses[step.tone])}>
                        {step.statusLabel}
                      </Badge>
                    </div>
                    <div className="mt-1 flex items-center justify-between gap-2">
                      <span className="text-[11px] text-zinc-400">{doc.type}</span>
                      {step.primaryAction.to ? (
                        <Link
                          to={step.primaryAction.to}
                          className="inline-flex items-center gap-0.5 text-[11px] font-medium text-zinc-700 hover:text-zinc-950 hover:underline"
                        >
                          {step.primaryAction.label}
                          <ArrowRight size={10} />
                        </Link>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setSearchParams({ doc: doc.id }, { replace: true })}
                          className="text-[11px] font-medium text-zinc-700 hover:text-zinc-950 hover:underline"
                        >
                          View progress
                        </button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>
        </aside>
      </div>
    </div>
  );
}
