import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  BadgeCheck,
  Check,
  ChevronDown,
  ChevronRight,
  Clock,
  Copy,
  Files,
  GitCompare,
  Inbox,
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
  PipelineStageState,
  StageIconKey,
  StageStatus,
} from '../types';
import { useApp } from '../hooks/useApp';
import {
  buildStageStates,
  completedStageMessages,
  overallPipelineProgress,
  PIPELINE_STAGES,
  resetStageStates,
  stageBaseDuration,
} from '../data/pipeline';
import { Card } from '../components/common/Card';
import { Button } from '../components/common/Button';
import { Badge } from '../components/common/Badge';
import { Modal } from '../components/common/Modal';
import { DocumentTypeIcon } from '../components/common/DocumentTypeIcon';
import { cn } from '../utils/cn';
import { formatDuration, formatShortDate } from '../utils/format';

type PipelineIcon = typeof Inbox;

const STAGE_ICONS: Record<StageIconKey, PipelineIcon> = {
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
    label: 'Waiting',
    badge: 'border-slate-200 bg-slate-50 text-slate-500',
    circle: 'border-slate-200 bg-white text-slate-400',
    bar: 'bg-slate-300',
    dot: 'bg-slate-300',
  },
};

const sleep = (ms: number) => new Promise<void>((resolve) => window.setTimeout(resolve, ms));

function seedFromId(id: string): number {
  return id.split('').reduce((sum, char) => sum + char.charCodeAt(0), 0);
}

function StageStatusBadge({ status }: { status: StageStatus }) {
  const meta = stageStatusMeta[status];
  return (
    <Badge className={meta.badge} dotClassName={cn(meta.dot, status === 'active' && 'animate-pulse')}>
      {meta.label}
    </Badge>
  );
}

export default function PipelinePage() {
  const { documents, markDocumentProcessed, toast } = useApp();
  const [searchParams, setSearchParams] = useSearchParams();
  const docParam = searchParams.get('doc');

  const selectedDoc = useMemo(
    () =>
      documents.find((doc) => doc.id === docParam) ??
      documents.find((doc) => doc.id === 'doc-0002') ??
      documents[0],
    [documents, docParam],
  );
  const selectedDocId = selectedDoc?.id ?? '';
  const seed = selectedDoc ? seedFromId(selectedDoc.id) : 0;

  const selectorDocs = useMemo(() => {
    const priority = documents.filter((doc) => doc.status !== 'verified');
    const recent = documents;
    const combined = Array.from(
      new Map([...priority, ...recent].map((doc) => [doc.id, doc])).values(),
    );
    if (selectedDoc && !combined.some((doc) => doc.id === selectedDoc.id)) {
      combined.push(selectedDoc);
    }
    return combined;
  }, [documents, selectedDoc]);

  const [stages, setStages] = useState<PipelineStageState[]>(() =>
    selectedDoc ? buildStageStates(selectedDoc.status, seedFromId(selectedDoc.id)) : [],
  );
  const [isRunning, setIsRunning] = useState(false);
  const [selectedStageId, setSelectedStageId] = useState<string | null>(null);
  const runTokenRef = useRef(0);

  useEffect(() => {
    runTokenRef.current += 1;
    if (!selectedDoc) return;
    setStages(buildStageStates(selectedDoc.status, seedFromId(selectedDoc.id)));
    setIsRunning(false);
    setSelectedStageId(null);
    // Reset only when the selected document changes, not when its status updates after a run.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedDocId]);

  useEffect(
    () => () => {
      runTokenRef.current += 1;
    },
    [],
  );

  const overallProgress = overallPipelineProgress(stages);
  const completedCount = stages.filter((stage) => stage.status === 'completed').length;
  const warningCount = stages.filter((stage) => stage.status === 'warning').length;
  const failedCount = stages.filter((stage) => stage.status === 'failed').length;
  const totalDuration = stages.reduce((sum, stage) => sum + stage.durationMs, 0);
  const activeStage = stages.find((stage) => stage.status === 'active');
  const nextActionStage =
    stages.find((stage) => stage.status === 'warning' || stage.status === 'failed') ??
    activeStage ??
    stages.find((stage) => stage.status === 'pending');
  const currentStage = isRunning ? activeStage : nextActionStage;
  const selectedStage = selectedStageId
    ? stages.find((stage) => stage.id === selectedStageId) ?? null
    : null;

  const selectDocument = (id: string) => {
    setSearchParams({ doc: id }, { replace: true });
  };

  const resetStages = () => {
    if (!selectedDoc) return;
    runTokenRef.current += 1;
    setStages(buildStageStates(selectedDoc.status, seed));
    setIsRunning(false);
    setSelectedStageId(null);
  };

  const runSimulation = async () => {
    if (isRunning || !selectedDoc) return;
    const runId = ++runTokenRef.current;
    setIsRunning(true);
    setSelectedStageId(null);
    setStages(resetStageStates());

    for (let index = 0; index < PIPELINE_STAGES.length; index += 1) {
      if (runTokenRef.current !== runId) return;
      const definition = PIPELINE_STAGES[index];
      const durationMs = stageBaseDuration(definition.id, seed + index);
      const activeMessages: PipelineStageState['messages'] = [
        { level: 'info', text: 'Stage in progress. Streaming stage-level results.' },
        { level: 'info', text: 'Local demo simulation; no real OCR or AI engine is running.' },
      ];

      setStages((prev) =>
        prev.map((stage, stageIndex) =>
          stageIndex === index
            ? {
                ...stage,
                status: 'active',
                progress: 8,
                durationMs: 0,
                messages: activeMessages,
              }
            : stage,
        ),
      );

      for (const step of [28, 52, 76, 92]) {
        await sleep(140);
        if (runTokenRef.current !== runId) return;
        setStages((prev) =>
          prev.map((stage, stageIndex) =>
            stageIndex === index
              ? {
                  ...stage,
                  progress: step,
                  durationMs: Math.round((durationMs * step) / 100),
                }
              : stage,
          ),
        );
      }

      await sleep(150);
      if (runTokenRef.current !== runId) return;
      setStages((prev) =>
        prev.map((stage, stageIndex) =>
          stageIndex === index
            ? {
                ...stage,
                status: 'completed',
                progress: 100,
                durationMs,
                messages: completedStageMessages(definition.id, durationMs),
              }
            : stage,
        ),
      );
    }

    if (runTokenRef.current !== runId) return;
    setIsRunning(false);
    markDocumentProcessed(selectedDoc.id);
    toast(`${selectedDoc.name} passed the simulated 11-stage pipeline and is now verified.`, 'success');
  };

  if (!selectedDoc) {
    return (
      <Card title="Processing Pipeline">
        <p className="text-[12px] text-slate-500">No documents are available to process.</p>
      </Card>
    );
  }

  const statusCopy = isRunning
    ? { label: 'Simulation running', className: 'border-blue-200 bg-blue-50 text-blue-700' }
    : selectedDoc.status === 'verified'
      ? { label: 'Verified', className: 'border-emerald-200 bg-emerald-50 text-emerald-700' }
      : selectedDoc.status === 'pending_review'
        ? { label: 'Awaiting human review', className: 'border-amber-200 bg-amber-50 text-amber-700' }
        : selectedDoc.status === 'failed'
          ? { label: 'Validation failed', className: 'border-red-200 bg-red-50 text-red-700' }
          : { label: 'Processing', className: 'border-blue-200 bg-blue-50 text-blue-700' };

  return (
    <div className="space-y-3.5">
      <Card bodyClassName="p-0">
        <div className="flex flex-col gap-3 border-b border-slate-100 px-4 py-3.5 2xl:flex-row 2xl:items-center 2xl:justify-between">
          <div className="flex min-w-0 flex-1 flex-col gap-2.5 sm:flex-row sm:items-center">
            <div className="flex min-w-0 items-center gap-2.5">
              <DocumentTypeIcon type={selectedDoc.type} size="md" />
              <div className="min-w-0">
                <label
                  htmlFor="pipeline-document"
                  className="block text-[10px] font-semibold uppercase tracking-[0.08em] text-slate-400"
                >
                  Active run
                </label>
                <div className="relative mt-0.5">
                  <select
                    id="pipeline-document"
                    value={selectedDoc.id}
                    onChange={(event) => selectDocument(event.target.value)}
                    disabled={isRunning}
                    className="h-7 max-w-[260px] cursor-pointer appearance-none truncate rounded-md border border-slate-200 bg-white pl-2 pr-7 text-[12.5px] font-semibold text-slate-800 transition focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/15 disabled:cursor-not-allowed disabled:bg-slate-50 sm:max-w-[320px]"
                  >
                    {selectorDocs.map((doc) => (
                      <option key={doc.id} value={doc.id}>
                        {doc.name} · {doc.status.replace('_', ' ')}
                      </option>
                    ))}
                  </select>
                  <ChevronDown
                    size={13}
                    className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400"
                  />
                </div>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-1.5 sm:ml-1">
              <span
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[10.5px] font-semibold',
                  statusCopy.className,
                )}
              >
                <span className="h-1.5 w-1.5 rounded-full bg-current opacity-80" />
                {statusCopy.label}
              </span>
              <span className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10.5px] font-medium text-slate-500">
                {selectedDoc.id} · {formatShortDate(selectedDoc.uploadedAt)}
              </span>
              <span className="inline-flex items-center gap-1 rounded-full border border-violet-200 bg-violet-50 px-2 py-0.5 text-[10.5px] font-semibold text-violet-700">
                Demo simulation
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {selectedDoc.status === 'pending_review' && !isRunning && (
              <Link
                to={`/review?doc=${selectedDoc.id}`}
                className="inline-flex h-8 items-center gap-1.5 rounded-md border border-amber-200 bg-amber-50 px-3 text-xs font-semibold text-amber-700 transition hover:border-amber-300 hover:bg-amber-100"
              >
                <UserCheck size={14} />
                Open review
              </Link>
            )}
            <Button
              variant="outline"
              size="sm"
              onClick={resetStages}
              disabled={isRunning}
              leftIcon={<RefreshCw size={13} />}
            >
              Reset
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={runSimulation}
              loading={isRunning}
              leftIcon={!isRunning ? <Play size={13} fill="currentColor" /> : undefined}
            >
              {isRunning
                ? 'Running simulation...'
                : selectedDoc.status === 'verified'
                  ? 'Re-run demo pipeline'
                  : 'Run demo pipeline'}
            </Button>
          </div>
        </div>

        <div className="overflow-x-auto px-4 py-4">
          <div className="flex min-w-[920px] items-start">
            {stages.map((stage, index) => {
              const Icon = STAGE_ICONS[stage.icon];
              const meta = stageStatusMeta[stage.status];
              const next = stages[index + 1];
              const connectorColor =
                stage.status === 'completed' && next && next.status !== 'pending'
                  ? 'bg-emerald-400'
                  : stage.status === 'failed'
                    ? 'bg-red-300'
                    : stage.status === 'active'
                      ? 'bg-blue-300'
                      : 'bg-slate-200';
              return (
                <Fragment key={stage.id}>
                  <button
                    type="button"
                    onClick={() => setSelectedStageId(stage.id)}
                    className="group flex w-[74px] shrink-0 flex-col items-center text-center"
                    aria-label={`Stage ${stage.order}: ${stage.name}, ${meta.label}. Open details.`}
                  >
                    <span
                      className={cn(
                        'flex h-9 w-9 items-center justify-center rounded-full border transition group-hover:scale-105',
                        meta.circle,
                        selectedStageId === stage.id && 'ring-2 ring-blue-400 ring-offset-2',
                      )}
                    >
                      {stage.status === 'completed' ? (
                        <Check size={15} strokeWidth={2.6} />
                      ) : stage.status === 'failed' ? (
                        <XCircle size={15} />
                      ) : stage.status === 'warning' ? (
                        <AlertTriangle size={15} />
                      ) : (
                        <Icon size={15} />
                      )}
                    </span>
                    <span
                      className={cn(
                        'mt-1.5 line-clamp-2 text-[10px] font-semibold leading-tight',
                        stage.status === 'pending' ? 'text-slate-500' : 'text-slate-700',
                      )}
                    >
                      {stage.shortName}
                    </span>
                    <span className="mt-0.5 text-[9.5px] tabular-nums text-slate-400">
                      {stage.order}/{stages.length}
                    </span>
                  </button>
                  {index < stages.length - 1 && (
                    <span className={cn('mt-[17px] h-[2px] min-w-[8px] flex-1 rounded-full', connectorColor)} />
                  )}
                </Fragment>
              );
            })}
          </div>
        </div>
      </Card>

      <div className="grid grid-cols-1 gap-3.5 xl:grid-cols-12">
        <div className="min-w-0 xl:col-span-8">
          <Card
            title="Pipeline stages"
            subtitle="Status, progress, duration and validation signals for every stage"
            actions={
              <span className="hidden items-center gap-2 text-[10.5px] text-slate-500 sm:inline-flex">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" /> Completed
                <span className="ml-1.5 h-1.5 w-1.5 rounded-full bg-amber-500" /> Warning
                <span className="ml-1.5 h-1.5 w-1.5 rounded-full bg-red-500" /> Failed
              </span>
            }
            bodyClassName="px-4 pb-1 pt-1"
          >
            <ol>
              {stages.map((stage, index) => {
                const Icon = STAGE_ICONS[stage.icon];
                const meta = stageStatusMeta[stage.status];
                const isLast = index === stages.length - 1;
                const alertMessage = stage.messages.find((message) => message.level !== 'info');
                const infoMessage = stage.messages[0];
                const isLoading = stage.status === 'active';
                return (
                  <li key={stage.id} className="flex gap-3">
                    <div className="flex shrink-0 flex-col items-center">
                      <span
                        className={cn(
                          'flex h-8 w-8 items-center justify-center rounded-full border',
                          meta.circle,
                        )}
                      >
                        {stage.status === 'completed' ? (
                          <Check size={14} strokeWidth={2.6} />
                        ) : stage.status === 'failed' ? (
                          <XCircle size={14} />
                        ) : stage.status === 'warning' ? (
                          <AlertTriangle size={14} />
                        ) : (
                          <Icon size={14} className={isLoading ? 'animate-pulse' : undefined} />
                        )}
                      </span>
                      {!isLast && (
                        <span
                          className={cn(
                            'my-1 w-px flex-1',
                            stage.status === 'completed' ? 'bg-emerald-200' : 'bg-slate-200',
                          )}
                        />
                      )}
                    </div>

                    <div
                      className={cn(
                        'min-w-0 flex-1 border-b border-slate-100 pb-3',
                        isLast && 'border-b-0',
                        index === 0 && 'pt-0.5',
                      )}
                    >
                      <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1.5">
                        <div className="min-w-0">
                          <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[12.5px] font-semibold text-slate-800">
                            <span className="tabular-nums text-slate-400">
                              {String(stage.order).padStart(2, '0')}
                            </span>
                            {stage.name}
                          </p>
                          <p className="mt-0.5 max-w-xl text-[11px] leading-snug text-slate-500">
                            {stage.description}
                          </p>
                        </div>
                        <div className="flex shrink-0 items-center gap-1.5">
                          <StageStatusBadge status={stage.status} />
                          <Button
                            variant="outline"
                            size="xs"
                            onClick={() => setSelectedStageId(stage.id)}
                            rightIcon={<ChevronRight size={12} />}
                          >
                            Details
                          </Button>
                        </div>
                      </div>

                      <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1.5">
                        <div className="flex items-center gap-2">
                          <div className="h-1.5 w-28 overflow-hidden rounded-full bg-slate-100 sm:w-36">
                            <div
                              className={cn('h-full rounded-full transition-all duration-200', meta.bar)}
                              style={{ width: `${stage.progress}%` }}
                            />
                          </div>
                          <span className="w-8 text-[10.5px] font-semibold tabular-nums text-slate-500">
                            {stage.progress}%
                          </span>
                        </div>
                        <span className="inline-flex items-center gap-1 text-[10.5px] text-slate-500">
                          <Clock size={12} className="text-slate-400" />
                          {stage.durationMs > 0
                            ? formatDuration(stage.durationMs)
                            : stage.status === 'active'
                              ? 'Running'
                              : '—'}
                        </span>
                        {stage.status === 'completed' && infoMessage && (
                          <span className="hidden max-w-[320px] truncate text-[10.5px] text-slate-400 md:inline">
                            {infoMessage.text}
                          </span>
                        )}
                      </div>

                      {alertMessage && (
                        <div
                          className={cn(
                            'mt-2 flex items-start gap-1.5 rounded-md border px-2.5 py-1.5 text-[10.5px] font-medium leading-snug',
                            alertMessage.level === 'error'
                              ? 'border-red-200 bg-red-50 text-red-700'
                              : 'border-amber-200 bg-amber-50 text-amber-800',
                          )}
                        >
                          {alertMessage.level === 'error' ? (
                            <XCircle size={13} className="mt-px shrink-0" />
                          ) : (
                            <AlertTriangle size={13} className="mt-px shrink-0" />
                          )}
                          {alertMessage.text}
                        </div>
                      )}
                    </div>
                  </li>
                );
              })}
            </ol>
          </Card>
        </div>

        <div className="min-w-0 space-y-3.5 xl:col-span-4">
          <Card
            title="Run summary"
            subtitle="Overall progress for the active document"
            actions={
              <span className="text-[11px] font-semibold tabular-nums text-slate-500">
                {completedCount}/{stages.length || PIPELINE_STAGES.length} stages
              </span>
            }
          >
            <div className="flex items-end justify-between gap-3">
              <div>
                <p className="text-[10.5px] font-semibold uppercase tracking-wide text-slate-400">
                  Overall progress
                </p>
                <p className="mt-1 text-[25px] font-bold leading-none tracking-[-0.03em] text-slate-900 tabular-nums">
                  {overallProgress}%
                </p>
              </div>
              <div className="text-right">
                <p className="text-[10.5px] text-slate-400">Processing time</p>
                <p className="mt-1 text-[13px] font-semibold tabular-nums text-slate-700">
                  {totalDuration > 0 ? formatDuration(totalDuration) : '—'}
                </p>
              </div>
            </div>
            <div className="mt-3 h-2 overflow-hidden rounded-full bg-slate-100">
              <div
                className={cn(
                  'h-full rounded-full transition-all duration-200',
                  failedCount > 0 ? 'bg-red-500' : isRunning ? 'bg-blue-600' : 'bg-emerald-500',
                )}
                style={{ width: `${overallProgress}%` }}
              />
            </div>
            <p className="mt-2 text-[11px] text-slate-500">
              {isRunning && activeStage
                ? `Running stage ${activeStage.order} of ${stages.length}: ${activeStage.name}.`
                : currentStage
                  ? `Stage ${currentStage.order} of ${stages.length} · ${stageStatusMeta[currentStage.status].label}: ${currentStage.name}.`
                  : 'All stages completed.'}
            </p>

            <dl className="mt-3.5 divide-y divide-slate-100 overflow-hidden rounded-lg border border-slate-200">
              {[
                ['Document', selectedDoc.name],
                ['Type', selectedDoc.type],
                ['Intake', selectedDoc.source],
                ['Uploaded', formatShortDate(selectedDoc.uploadedAt)],
                ['Confidence', selectedDoc.status === 'processing' ? 'Pending' : `${selectedDoc.confidence.toFixed(1)}%`],
              ].map(([label, value]) => (
                <div key={label} className="flex items-center justify-between gap-3 px-3 py-2">
                  <dt className="text-[11px] text-slate-500">{label}</dt>
                  <dd className="max-w-[64%] truncate text-right text-[11.5px] font-semibold text-slate-800">
                    {value}
                  </dd>
                </div>
              ))}
            </dl>

            <div className="mt-3 grid grid-cols-3 gap-2">
              <div className="rounded-md border border-emerald-100 bg-emerald-50/70 px-2.5 py-2">
                <p className="text-[9.5px] font-semibold uppercase tracking-wide text-emerald-700/70">
                  Complete
                </p>
                <p className="mt-0.5 text-[16px] font-bold leading-none text-emerald-700 tabular-nums">
                  {completedCount}
                </p>
              </div>
              <div className="rounded-md border border-amber-100 bg-amber-50/70 px-2.5 py-2">
                <p className="text-[9.5px] font-semibold uppercase tracking-wide text-amber-700/70">
                  Warnings
                </p>
                <p className="mt-0.5 text-[16px] font-bold leading-none text-amber-700 tabular-nums">
                  {warningCount}
                </p>
              </div>
              <div className="rounded-md border border-red-100 bg-red-50/70 px-2.5 py-2">
                <p className="text-[9.5px] font-semibold uppercase tracking-wide text-red-700/70">
                  Failed
                </p>
                <p className="mt-0.5 text-[16px] font-bold leading-none text-red-700 tabular-nums">
                  {failedCount}
                </p>
              </div>
            </div>

            {!isRunning && selectedDoc.status === 'pending_review' && (
              <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50/70 p-3">
                <div className="flex items-start gap-2">
                  <AlertTriangle size={14} className="mt-0.5 shrink-0 text-amber-600" />
                  <div>
                    <p className="text-[11.5px] font-semibold text-amber-900">
                      Human decision required
                    </p>
                    <p className="mt-0.5 text-[11px] leading-relaxed text-amber-800">
                      Flagged fields are waiting in the Review Center. Approve them to complete stage
                      10, or run the demo pipeline to simulate an exception-free pass.
                    </p>
                  </div>
                </div>
                <Link
                  to={`/review?doc=${selectedDoc.id}`}
                  className="mt-2.5 inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-md bg-ink px-3 text-xs font-semibold text-white transition hover:bg-slate-800"
                >
                  <UserCheck size={14} />
                  Open Review Center
                </Link>
              </div>
            )}

            {!isRunning && selectedDoc.status === 'failed' && (
              <div className="mt-3 rounded-lg border border-red-200 bg-red-50/70 p-3">
                <div className="flex items-start gap-2">
                  <XCircle size={14} className="mt-0.5 shrink-0 text-red-600" />
                  <div>
                    <p className="text-[11.5px] font-semibold text-red-900">
                      Pipeline stopped at {currentStage?.name ?? 'validation'}
                    </p>
                    <p className="mt-0.5 text-[11px] leading-relaxed text-red-800">
                      Review the flagged fields, correct the source document, then upload a new copy
                      or re-run this local demo.
                    </p>
                  </div>
                </div>
              </div>
            )}

            {!isRunning && selectedDoc.status === 'verified' && (
              <div className="mt-3 rounded-lg border border-emerald-200 bg-emerald-50/70 p-3">
                <div className="flex items-start gap-2">
                  <BadgeCheck size={14} className="mt-0.5 shrink-0 text-emerald-600" />
                  <div>
                    <p className="text-[11.5px] font-semibold text-emerald-900">
                      Verified and sealed
                    </p>
                    <p className="mt-0.5 text-[11px] leading-relaxed text-emerald-800">
                      All 11 stages completed and the audit trail was recorded. Open extraction to
                      inspect the structured output.
                    </p>
                  </div>
                </div>
                <Link
                  to={`/extraction?doc=${selectedDoc.id}`}
                  className="mt-2.5 inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-md border border-emerald-200 bg-white px-3 text-xs font-semibold text-emerald-700 transition hover:bg-emerald-50"
                >
                  <ScanText size={14} />
                  View extraction results
                </Link>
              </div>
            )}
          </Card>

          <div className="flex items-start gap-2.5 rounded-lg border border-slate-200 bg-white px-3.5 py-3 shadow-card">
            <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-slate-200 bg-slate-50 text-slate-500">
              <Clock size={14} />
            </span>
            <p className="text-[11px] leading-relaxed text-slate-500">
              <span className="font-semibold text-slate-700">Simulation notice:</span> stage progress,
              durations and logs are generated in your browser. This demo does not run OCR, AI
              extraction, deduplication or verification engines.
            </p>
          </div>
        </div>
      </div>

      <Modal
        open={Boolean(selectedStage)}
        onClose={() => setSelectedStageId(null)}
        title={
          selectedStage ? (
            <span className="flex flex-wrap items-center gap-2">
              <span className="tabular-nums text-slate-400">
                Stage {String(selectedStage.order).padStart(2, '0')}
              </span>
              {selectedStage.name}
            </span>
          ) : (
            'Stage details'
          )
        }
        subtitle={
          selectedStage
            ? `${selectedGroupLabel(selectedStage.icon)} · ${selectedDoc.name}`
            : undefined
        }
        size="md"
        footer={
          <>
            {selectedStage && selectedStage.status === 'warning' && (
              <Link
                to={`/review?doc=${selectedDoc.id}`}
                className="inline-flex h-8 items-center gap-1.5 rounded-md border border-amber-200 bg-amber-50 px-3 text-xs font-semibold text-amber-700 transition hover:bg-amber-100"
              >
                Open Review Center
              </Link>
            )}
            <Button variant="dark" size="sm" onClick={() => setSelectedStageId(null)}>
              Close
            </Button>
          </>
        }
      >
        {selectedStage && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <StageStatusBadge status={selectedStage.status} />
              <span className="text-[11px] text-slate-500">
                {formatDuration(selectedStage.durationMs)} · {selectedStage.progress}% complete
              </span>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-slate-100">
              <div
                className={cn('h-full rounded-full', stageStatusMeta[selectedStage.status].bar)}
                style={{ width: `${selectedStage.progress}%` }}
              />
            </div>

            <div>
              <h3 className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                What this stage does
              </h3>
              <p className="mt-1.5 text-[12.5px] leading-relaxed text-slate-600">
                {selectedStage.description}
              </p>
            </div>

            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
              {[
                ['Stage', `${selectedStage.order} of ${PIPELINE_STAGES.length}`],
                ['Progress', `${selectedStage.progress}%`],
                ['Duration', selectedStage.durationMs > 0 ? formatDuration(selectedStage.durationMs) : '—'],
              ].map(([label, value]) => (
                <div key={label} className="rounded-md border border-slate-200 bg-slate-50/70 px-3 py-2">
                  <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                    {label}
                  </p>
                  <p className="mt-0.5 text-[12.5px] font-bold text-slate-800">{value}</p>
                </div>
              ))}
            </div>

            <div>
              <h3 className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                Stage log
              </h3>
              <ul className="mt-2 space-y-1.5">
                {selectedStage.messages.map((message, index) => (
                  <li
                    key={`${message.text}-${index}`}
                    className={cn(
                      'flex items-start gap-2 rounded-md border px-3 py-2 text-[11.5px] leading-relaxed',
                      message.level === 'error'
                        ? 'border-red-200 bg-red-50 text-red-700'
                        : message.level === 'warning'
                          ? 'border-amber-200 bg-amber-50 text-amber-800'
                          : 'border-slate-200 bg-slate-50/70 text-slate-600',
                    )}
                  >
                    {message.level === 'error' ? (
                      <XCircle size={14} className="mt-0.5 shrink-0" />
                    ) : message.level === 'warning' ? (
                      <AlertTriangle size={14} className="mt-0.5 shrink-0" />
                    ) : (
                      <Check size={14} className="mt-0.5 shrink-0 text-emerald-600" />
                    )}
                    <span>{message.text}</span>
                  </li>
                ))}
              </ul>
            </div>

            <p className="rounded-md border border-violet-100 bg-violet-50/70 px-3 py-2 text-[10.5px] leading-relaxed text-violet-800">
              Demo log entry. Stage output is simulated from local state and is not produced by an OCR
              or AI service.
            </p>
          </div>
        )}
      </Modal>
    </div>
  );
}

function selectedGroupLabel(icon: StageIconKey): string {
  const labels: Record<StageIconKey, string> = {
    ingest: 'Intake',
    preflight: 'Quality gate',
    classify: 'Classification',
    ocr: 'Recognition',
    extract: 'Structured extraction',
    dedupe: 'Duplicate control',
    pii: 'Validation & privacy',
    compare: 'Comparison',
    retry: 'Recovery',
    review: 'Human review',
    verify: 'Final control',
  };
  return labels[icon];
}

