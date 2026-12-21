import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  BadgeCheck,
  Bug,
  Check,
  ChevronDown,
  Clock,
  Copy,
  Files,
  GitCompare,
  Inbox,
  Loader2,
  Play,
  RefreshCw,
  ScanText,
  ShieldAlert,
  ShieldCheck,
  Table2,
  UserCheck,
  XCircle,
} from 'lucide-react';
import type {
  DocumentPipelinePayload,
  PipelineStageState,
  StageIconKey,
  StageStatus,
} from '../types';
import { useApp } from '../hooks/useApp';
import { documentsService } from '../services/documentsService';
import { Card } from '../components/common/Card';
import { Button } from '../components/common/Button';
import { Badge } from '../components/common/Badge';
import { EmptyState } from '../components/common/EmptyState';
import { Toggle } from '../components/common/Toggle';
import { DocumentTypeIcon } from '../components/common/DocumentTypeIcon';
import { cn } from '../utils/cn';
import { formatDateTime, formatDuration } from '../utils/format';

const STAGE_ICONS: Record<StageIconKey, typeof Inbox> = {
  ingest: Inbox,
  preflight: ShieldCheck,
  classify: Files,
  ocr: ScanText,
  extract: Table2,
  dedupe: Copy,
  pii: ShieldAlert,
  compare: GitCompare,
  retry: RefreshCw,
  review: UserCheck,
  verify: BadgeCheck,
};

const stageStatusMeta: Record<
  StageStatus,
  { label: string; badge: string; circle: string; bar: string; dot: string }
> = {
  completed: {
    label: 'Completed',
    badge: 'border-emerald-200 bg-emerald-50 text-emerald-700',
    circle: 'border-emerald-200 bg-emerald-50 text-emerald-600',
    bar: 'bg-emerald-500',
    dot: 'bg-emerald-500',
  },
  active: {
    label: 'In progress',
    badge: 'border-blue-200 bg-blue-50 text-blue-700',
    circle: 'border-blue-600 bg-blue-600 text-white ring-4 ring-blue-100',
    bar: 'bg-blue-600',
    dot: 'bg-blue-500',
  },
  warning: {
    label: 'Needs review',
    badge: 'border-amber-200 bg-amber-50 text-amber-700',
    circle: 'border-amber-300 bg-amber-50 text-amber-600',
    bar: 'bg-amber-500',
    dot: 'bg-amber-500',
  },
  failed: {
    label: 'Failed',
    badge: 'border-red-200 bg-red-50 text-red-700',
    circle: 'border-red-300 bg-red-50 text-red-600',
    bar: 'bg-red-500',
    dot: 'bg-red-500',
  },
  pending: {
    label: 'Pending',
    badge: 'border-slate-200 bg-slate-50 text-slate-500',
    circle: 'border-slate-200 bg-white text-slate-400',
    bar: 'bg-slate-300',
    dot: 'bg-slate-300',
  },
};

function StageStatusBadge({ status }: { status: StageStatus }) {
  const meta = stageStatusMeta[status] ?? stageStatusMeta.pending;
  return (
    <Badge className={meta.badge} dotClassName={cn(meta.dot, status === 'active' && 'animate-pulse')}>
      {meta.label}
    </Badge>
  );
}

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
  const [error, setError] = useState<string | null>(null);
  const [actionBusy, setActionBusy] = useState(false);
  const [debugMode, setDebugMode] = useState(false);
  const [expandedStageId, setExpandedStageId] = useState<string | null>(null);

  const loadPipeline = useCallback(async (docId: string, silent = false) => {
    if (!docId) return;
    if (!silent) setLoading(true);
    try {
      const data = await documentsService.getPipeline(docId);
      setPipeline(data);
      setError(null);
      if (data.job && (data.job.status === 'completed' || data.job.status === 'failed')) {
        void refreshDocuments().catch(() => undefined);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load pipeline details.');
    } finally {
      if (!silent) setLoading(false);
    }
  }, [refreshDocuments]);

  useEffect(() => {
    if (!selectedDocId) {
      setPipeline(null);
      return;
    }
    setExpandedStageId(null);
    void loadPipeline(selectedDocId);
  }, [selectedDocId, loadPipeline]);

  // Poll live while the backend job is queued or actively executing.
  const isJobRunning = pipeline?.job?.status === 'queued' || pipeline?.job?.status === 'processing';
  useEffect(() => {
    if (!selectedDocId || !isJobRunning) return;
    const timer = window.setInterval(() => {
      void loadPipeline(selectedDocId, true);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [selectedDocId, isJobRunning, loadPipeline]);

  const handleRetry = async () => {
    if (!pipeline?.job) return;
    setActionBusy(true);
    try {
      await documentsService.retryJob(pipeline.job.id);
      toast('Failed job re-queued for processing.', 'success');
      await Promise.all([loadPipeline(selectedDocId), refreshDocuments(), refreshActivities()]);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to retry job.', 'error');
    } finally {
      setActionBusy(false);
    }
  };

  const handleReprocess = async () => {
    if (!selectedDoc) return;
    setActionBusy(true);
    try {
      const res = await documentsService.triggerExtraction(selectedDoc.id);
      toast(
        res.alreadyRunning ? 'A processing job is already running for this document.' : 'New processing run queued.',
        res.alreadyRunning ? 'info' : 'success',
      );
      await Promise.all([loadPipeline(selectedDoc.id), refreshDocuments(), refreshActivities()]);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to start processing job.', 'error');
    } finally {
      setActionBusy(false);
    }
  };

  if (!selectedDoc) {
    return (
      <Card title="Processing Pipeline">
        <EmptyState
          icon={Inbox}
          title="No documents available"
          description="Upload a document to inspect real server-side pipeline stages, timings, outputs, and errors."
          action={
            <Link
              to="/upload"
              className="inline-flex h-8 items-center gap-1.5 rounded-md bg-blue-600 px-3 text-xs font-semibold text-white transition hover:bg-blue-700"
            >
              Upload document
            </Link>
          }
        />
      </Card>
    );
  }

  const job = pipeline?.job ?? null;
  const stages: PipelineStageState[] = pipeline?.stages ?? [];
  const overallProgress = job?.progress ?? 0;
  const completedCount = stages.filter((s) => s.status === 'completed' || s.status === 'warning').length;
  const failedStage = stages.find((s) => s.status === 'failed');

  return (
    <div className="space-y-3.5">
      <Card bodyClassName="p-4">
        <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
          <div className="flex min-w-0 items-center gap-2.5">
            <DocumentTypeIcon type={selectedDoc.type} size="md" />
            <div className="min-w-0">
              <label htmlFor="pipeline-doc" className="block text-[10px] font-semibold uppercase tracking-[0.08em] text-slate-400">
                Document
              </label>
              <div className="relative mt-0.5">
                <select
                  id="pipeline-doc"
                  value={selectedDoc.id}
                  onChange={(e) => setSearchParams({ doc: e.target.value }, { replace: true })}
                  className="h-7 max-w-[280px] cursor-pointer appearance-none truncate rounded-md border border-slate-200 bg-white pl-2 pr-7 text-[12.5px] font-semibold text-slate-800 sm:max-w-[360px]"
                >
                  {documents.map((doc) => (
                    <option key={doc.id} value={doc.id}>
                      {doc.name} · {doc.type} · {doc.status}
                    </option>
                  ))}
                </select>
                <ChevronDown size={13} className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-slate-400" />
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <label className="flex cursor-pointer items-center gap-2 text-[11.5px] font-medium text-slate-600">
              <Toggle checked={debugMode} onChange={setDebugMode} label="Inspect stage outputs" />
              <Bug size={13} className="text-slate-400" />
              Debug outputs
            </label>
            <Button
              variant="outline"
              size="sm"
              onClick={() => void loadPipeline(selectedDoc.id)}
              leftIcon={<RefreshCw size={13} className={cn(loading && 'animate-spin')} />}
            >
              Refresh
            </Button>
            {job?.status === 'failed' ? (
              <Button
                variant="primary"
                size="sm"
                onClick={handleRetry}
                disabled={actionBusy}
                leftIcon={actionBusy ? <Loader2 size={13} className="animate-spin" /> : <RefreshCw size={13} />}
              >
                Retry failed job
              </Button>
            ) : (
              <Button
                variant="primary"
                size="sm"
                onClick={handleReprocess}
                disabled={actionBusy || isJobRunning}
                leftIcon={isJobRunning ? <Loader2 size={13} className="animate-spin" /> : <Play size={13} />}
              >
                {isJobRunning ? 'Processing…' : 'Re-run pipeline'}
              </Button>
            )}
          </div>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-3 border-t border-slate-100 pt-3.5 sm:grid-cols-5">
          <div>
            <p className="text-[10.5px] font-semibold uppercase tracking-wide text-slate-400">Job status</p>
            <p className="mt-1 text-[13px] font-bold capitalize text-slate-800">{job?.status ?? 'Not queued'}</p>
          </div>
          <div>
            <p className="text-[10.5px] font-semibold uppercase tracking-wide text-slate-400">Approval state</p>
            <p className="mt-1 text-[13px] font-bold text-slate-800">
              {selectedDoc.workflowState === 'APPROVED'
                ? 'Approved'
                : selectedDoc.workflowState === 'PENDING_REVIEW'
                  ? 'Pending review'
                  : selectedDoc.workflowState === 'REJECTED'
                    ? 'Rejected'
                    : selectedDoc.workflowState === 'VERIFICATION_FAILED'
                      ? 'Verification failed'
                      : selectedDoc.status === 'verified'
                        ? 'Approved'
                        : selectedDoc.status === 'pending_review'
                          ? 'Pending review'
                          : 'Processing'}
            </p>
          </div>
          <div>
            <p className="text-[10.5px] font-semibold uppercase tracking-wide text-slate-400">Progress</p>
            <p className="mt-1 text-[13px] font-bold tabular-nums text-slate-800">
              {overallProgress}% ({completedCount}/{stages.length || 11})
            </p>
          </div>
          <div>
            <p className="text-[10.5px] font-semibold uppercase tracking-wide text-slate-400">Attempts</p>
            <p className="mt-1 text-[13px] font-bold tabular-nums text-slate-800">{job?.attempts ?? 0}</p>
          </div>
          <div>
            <p className="text-[10.5px] font-semibold uppercase tracking-wide text-slate-400">Total duration</p>
            <p className="mt-1 text-[13px] font-bold tabular-nums text-slate-800">
              {job?.durationMs ? formatDuration(job.durationMs) : isJobRunning ? 'Running…' : '—'}
            </p>
          </div>
        </div>

        <div className="mt-3 h-2 overflow-hidden rounded-full bg-slate-100">
          <div
            className={cn(
              'h-full rounded-full transition-all duration-300',
              job?.status === 'failed'
                ? 'bg-red-500'
                : job?.status === 'completed'
                  ? 'bg-emerald-500'
                  : 'bg-blue-600',
            )}
            style={{ width: `${Math.min(100, overallProgress)}%` }}
          />
        </div>
      </Card>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-[12px] text-red-700">
          {error}
        </div>
      )}

      {job?.status === 'failed' && (job.error || failedStage?.error) && (
        <div className="flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 p-3.5 text-[12px] text-red-800">
          <XCircle size={16} className="mt-0.5 shrink-0 text-red-600" />
          <div>
            <p className="font-semibold">
              Pipeline failed{failedStage ? ` at stage: ${failedStage.name}` : ''}
            </p>
            <p className="mt-0.5 text-red-700">{job.error ?? failedStage?.error}</p>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 gap-3.5 xl:grid-cols-12">
        <div className="xl:col-span-8">
          <Card
            title="Pipeline stages"
            subtitle="Actual server-side execution status persisted in PostgreSQL"
            bodyClassName="divide-y divide-slate-100 p-0"
          >
            {stages.map((stage) => {
              const Icon = STAGE_ICONS[stage.icon] ?? Inbox;
              const meta = stageStatusMeta[stage.status] ?? stageStatusMeta.pending;
              const showDebug = debugMode || expandedStageId === stage.id;
              return (
                <div key={stage.id} className="px-4 py-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="flex min-w-0 items-start gap-3">
                      <span
                        className={cn(
                          'mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full border',
                          meta.circle,
                        )}
                      >
                        {stage.status === 'completed' ? (
                          <Check size={14} />
                        ) : stage.status === 'failed' ? (
                          <XCircle size={14} />
                        ) : stage.status === 'warning' ? (
                          <AlertTriangle size={14} />
                        ) : (
                          <Icon size={14} />
                        )}
                      </span>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="text-[12.5px] font-semibold text-slate-800">
                            {stage.order}. {stage.name}
                          </p>
                          <StageStatusBadge status={stage.status} />
                        </div>
                        <p className="mt-0.5 text-[11px] text-slate-500">{stage.description}</p>
                        {stage.messages.length > 0 && (
                          <ul className="mt-1.5 space-y-0.5">
                            {stage.messages.map((msg, i) => (
                              <li
                                key={i}
                                className={cn(
                                  'text-[11px]',
                                  msg.level === 'error'
                                    ? 'font-medium text-red-700'
                                    : msg.level === 'warning'
                                      ? 'text-amber-700'
                                      : 'text-slate-600',
                                )}
                              >
                                • {msg.text}
                              </li>
                            ))}
                          </ul>
                        )}
                        <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[10px] text-slate-400">
                          {stage.startedAt && (
                            <span className="inline-flex items-center gap-1">
                              <Clock size={10} />
                              Start: {formatDateTime(stage.startedAt)}
                            </span>
                          )}
                          {stage.finishedAt && <span>End: {formatDateTime(stage.finishedAt)}</span>}
                          {stage.durationMs > 0 && <span>Duration: {stage.durationMs} ms</span>}
                        </div>
                      </div>
                    </div>

                    {stage.output && (
                      <button
                        type="button"
                        onClick={() => setExpandedStageId((prev) => (prev === stage.id ? null : stage.id))}
                        className="text-[10.5px] font-semibold text-blue-700 hover:underline"
                      >
                        {showDebug ? 'Hide output' : 'View output'}
                      </button>
                    )}
                  </div>

                  {showDebug && stage.output && (
                    <pre className="mt-2.5 overflow-x-auto rounded-md border border-slate-200 bg-slate-900 p-2.5 text-[10.5px] leading-relaxed text-slate-100">
                      {JSON.stringify(stage.output, null, 2)}
                    </pre>
                  )}
                </div>
              );
            })}
          </Card>
        </div>

        <div className="space-y-3.5 xl:col-span-4">
          <Card title="Execution history" subtitle="Recent runs for this document" bodyClassName="p-3.5">
            {pipeline?.history && pipeline.history.length > 0 ? (
              <ul className="space-y-2">
                {pipeline.history.map((run) => (
                  <li key={run.id} className="rounded-md border border-slate-200 bg-slate-50/70 p-2.5 text-[11px]">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold capitalize text-slate-800">{run.status}</span>
                      <span className="tabular-nums text-slate-500">
                        {run.durationMs ? formatDuration(run.durationMs) : '—'}
                      </span>
                    </div>
                    <p className="mt-0.5 text-[10.5px] text-slate-500">
                      Stage: {run.stage} · {run.progress}%
                    </p>
                    <p className="mt-0.5 text-[10px] text-slate-400">{formatDateTime(run.createdAt)}</p>
                    {run.error && <p className="mt-1 text-[10.5px] text-red-700">{run.error}</p>}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="py-4 text-center text-[11.5px] text-slate-500">No job history recorded yet.</p>
            )}
          </Card>

          <Card title="Next steps" bodyClassName="space-y-2 p-3.5">
            <Link
              to={`/extraction?doc=${selectedDoc.id}`}
              className="flex h-8 w-full items-center justify-center gap-1.5 rounded-md border border-slate-200 bg-white text-[12px] font-semibold text-slate-700 hover:bg-slate-50"
            >
              <ScanText size={13} />
              View extraction results
            </Link>
            <Link
              to={`/review?doc=${selectedDoc.id}`}
              className="flex h-8 w-full items-center justify-center gap-1.5 rounded-md border border-slate-200 bg-white text-[12px] font-semibold text-slate-700 hover:bg-slate-50"
            >
              <ShieldCheck size={13} />
              Open Review Center
            </Link>
          </Card>
        </div>
      </div>
    </div>
  );
}
