import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Eye,
  FileText,
  GitCompare,
  ScanText,
  ShieldCheck,
  Workflow,
  XCircle,
} from 'lucide-react';
import type { DocumentItem } from '../../types';
import { buildExtraction } from '../../data/extraction';
import {
  formatBytes,
  formatDateTime,
  formatNumber,
  formatPercent,
} from '../../utils/format';
import { cn } from '../../utils/cn';
import { Modal } from '../common/Modal';
import {
  ExtractionBadge,
  StatusBadge,
  VerificationBadge,
} from '../common/Badge';
import { DocumentTypeIcon } from '../common/DocumentTypeIcon';
import { DocumentPreview } from './DocumentPreview';

type ModalView = 'preview' | 'details';

interface DocumentPreviewModalProps {
  document: DocumentItem | null;
  initialView?: ModalView;
  onClose: () => void;
}

const linkButtonClass =
  'inline-flex h-8 items-center justify-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 shadow-[0_1px_2px_rgba(15,23,42,0.03)] transition hover:border-slate-300 hover:bg-slate-50';

export function DocumentPreviewModal({
  document,
  initialView = 'preview',
  onClose,
}: DocumentPreviewModalProps) {
  const [view, setView] = useState<ModalView>(initialView);

  useEffect(() => {
    setView(initialView);
  }, [initialView, document?.id]);

  const extraction = useMemo(
    () => (document ? buildExtraction(document) : null),
    [document],
  );

  if (!document || !extraction) return null;

  const flagged = extraction.flaggedCount;
  const reviewLink = `/review?doc=${document.id}`;
  const pipelineLink = `/pipeline?doc=${document.id}`;
  const extractionLink = `/extraction?doc=${document.id}`;

  const timeline = [
    {
      title: 'Document uploaded',
      description: `${document.source} · ${formatBytes(document.sizeBytes)}`,
      meta: formatDateTime(document.uploadedAt),
      state: 'done' as const,
    },
    {
      title: 'Classification & OCR',
      description:
        document.status === 'processing'
          ? 'OCR is running in the demo pipeline.'
          : `Classified as ${document.type} · ${document.pages} ${document.pages === 1 ? 'page' : 'pages'} indexed.`,
      meta: document.status === 'processing' ? 'In progress' : 'Completed',
      state: document.status === 'processing' ? ('active' as const) : ('done' as const),
    },
    {
      title: 'Data extraction',
      description: extraction.ready
        ? `${extraction.fields.length} fields extracted · ${formatPercent(extraction.averageConfidence)} average confidence.`
        : 'Waiting for OCR to finish before extraction starts.',
      meta: extraction.ready ? 'Completed' : 'Pending',
      state: extraction.ready ? ('done' as const) : ('pending' as const),
    },
    {
      title: 'Verification',
      description:
        document.status === 'verified'
          ? 'All checks passed. Output sealed and published.'
          : document.status === 'pending_review'
            ? `${flagged} flagged field${flagged === 1 ? '' : 's'} sent to human review.`
            : document.status === 'failed'
              ? 'Validation failed. The document needs correction.'
              : 'Verification starts after extraction completes.',
      meta:
        document.status === 'verified'
          ? 'Passed'
          : document.status === 'pending_review'
            ? 'Awaiting review'
            : document.status === 'failed'
              ? 'Failed'
              : 'Pending',
      state:
        document.status === 'verified'
          ? ('done' as const)
          : document.status === 'pending_review'
            ? ('warning' as const)
            : document.status === 'failed'
              ? ('failed' as const)
              : ('pending' as const),
    },
  ];

  const checks = [
    { label: 'File format & integrity', detail: 'PDF / image signature valid', state: 'passed' as const },
    {
      label: 'Classification match',
      detail: `${document.type} schema selected`,
      state: document.status === 'processing' ? ('pending' as const) : ('passed' as const),
    },
    {
      label: 'Field quality',
      detail: extraction.ready
        ? `${extraction.fields.length - flagged} of ${extraction.fields.length} fields validated`
        : 'Extraction pending',
      state: extraction.ready ? (flagged > 0 ? ('warning' as const) : ('passed' as const)) : ('pending' as const),
    },
    {
      label: 'Duplicate screening',
      detail:
        document.id === 'doc-0005'
          ? '87% similarity · cleared as recurring invoice'
          : 'No blocking duplicate in the workspace',
      state: 'passed' as const,
    },
    { label: 'PII screening', detail: 'Sensitive identifiers masked', state: 'passed' as const },
    {
      label: 'Final verification',
      detail:
        document.status === 'verified'
          ? 'Audit seal recorded'
          : document.status === 'pending_review'
            ? 'Waiting for reviewer decision'
            : document.status === 'failed'
              ? 'Validation failed'
              : 'Pipeline still running',
      state:
        document.status === 'verified'
          ? ('passed' as const)
          : document.status === 'pending_review'
            ? ('warning' as const)
            : document.status === 'failed'
              ? ('failed' as const)
              : ('pending' as const),
    },
  ];

  const metaRows = [
    ['Document ID', document.id],
    ['Document type', document.type],
    ['Uploaded', formatDateTime(document.uploadedAt)],
    ['File size', formatBytes(document.sizeBytes)],
    ['Pages', `${document.pages}`],
    ['Intake channel', document.source],
    ['Uploaded by', document.uploadedBy],
    ['Vendor / entity', document.vendor ?? 'Not assigned'],
    ['Confidence', document.status === 'processing' ? 'Pending' : formatPercent(document.confidence)],
  ];

  return (
    <Modal
      open={Boolean(document)}
      onClose={onClose}
      size="2xl"
      title={
        <span className="flex items-center gap-2.5">
          <DocumentTypeIcon type={document.type} size="md" />
          <span className="min-w-0">
            <span className="block truncate text-[15px] font-semibold text-slate-900">
              {document.name}
            </span>
            <span className="mt-0.5 block text-[11px] font-normal text-slate-500">
              {document.type} · {document.id} · {formatBytes(document.sizeBytes)}
            </span>
          </span>
        </span>
      }
      subtitle={
        <span className="mt-2 flex flex-wrap items-center gap-1.5">
          <StatusBadge status={document.status} />
          <VerificationBadge status={document.verification} />
          <span className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10.5px] font-medium text-slate-500">
            Synthetic demo record
          </span>
        </span>
      }
      bodyClassName="px-4 py-4 sm:px-5"
    >
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex rounded-md border border-slate-200 bg-slate-50 p-0.5">
          {(
            [
              { id: 'preview' as const, label: 'Document preview', icon: Eye },
              { id: 'details' as const, label: 'Document details', icon: FileText },
            ]
          ).map((tab) => {
            const Icon = tab.icon;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setView(tab.id)}
                className={cn(
                  'inline-flex h-7 items-center gap-1.5 rounded-[5px] px-3 text-[11.5px] font-semibold transition',
                  view === tab.id
                    ? 'bg-ink text-white shadow-sm'
                    : 'text-slate-500 hover:text-slate-800',
                )}
              >
                <Icon size={13} />
                {tab.label}
              </button>
            );
          })}
        </div>
        <span className="inline-flex items-center gap-1.5 text-[10.5px] font-medium text-slate-400">
          <ScanText size={13} />
          Page 1 of {document.pages} · generated preview
        </span>
      </div>

      {view === 'preview' ? (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          <div className="rounded-lg border border-slate-200 bg-slate-100/80 p-3 sm:p-5 lg:col-span-7">
            <div className="mx-auto max-w-[430px]">
              <DocumentPreview document={document} />
            </div>
            <p className="mt-3 text-center text-[10.5px] text-slate-500">
              This preview is generated from synthetic data. It is not a real source file.
            </p>
          </div>

          <div className="space-y-4 lg:col-span-5">
            <div>
              <h3 className="section-title">Document information</h3>
              <dl className="mt-2 divide-y divide-slate-100 overflow-hidden rounded-lg border border-slate-200">
                {metaRows.slice(0, 7).map(([label, value]) => (
                  <div key={label} className="flex items-start justify-between gap-3 px-3 py-2">
                    <dt className="text-[11px] text-slate-500">{label}</dt>
                    <dd className="max-w-[62%] text-right text-[11.5px] font-medium text-slate-800">
                      {value}
                    </dd>
                  </div>
                ))}
              </dl>
            </div>

            <div>
              <h3 className="section-title">Continue with this document</h3>
              <div className="mt-2 grid grid-cols-2 gap-2">
                <Link to={extractionLink} onClick={onClose} className={linkButtonClass}>
                  <ScanText size={13} />
                  Extraction
                </Link>
                <Link to={pipelineLink} onClick={onClose} className={linkButtonClass}>
                  <Workflow size={13} />
                  Pipeline
                </Link>
                <Link to="/validation" onClick={onClose} className={linkButtonClass}>
                  <GitCompare size={13} />
                  Compare
                </Link>
                <Link
                  to={reviewLink}
                  onClick={onClose}
                  className={cn(
                    linkButtonClass,
                    document.status === 'pending_review' &&
                      'border-blue-200 bg-blue-50 text-blue-700 hover:border-blue-300 hover:bg-blue-100',
                  )}
                >
                  <ShieldCheck size={13} />
                  Review
                </Link>
              </div>
            </div>

            <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
              <div className="flex items-start gap-2.5">
                <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-slate-200 bg-white text-slate-500">
                  <Clock size={14} />
                </span>
                <div>
                  <p className="text-[11.5px] font-semibold text-slate-800">
                    {document.status === 'verified'
                      ? 'Verified and ready to use'
                      : document.status === 'pending_review'
                        ? 'Waiting for a reviewer decision'
                        : document.status === 'failed'
                          ? 'Validation failed'
                          : 'Processing in the demo pipeline'}
                  </p>
                  <p className="mt-0.5 text-[11px] leading-relaxed text-slate-500">
                    {document.status === 'pending_review'
                      ? 'Open the Review Center to compare flagged fields with source evidence.'
                      : document.status === 'failed'
                        ? 'Check the pipeline log, correct the source document and upload it again.'
                        : 'All processing statuses on this page are local demo state.'}
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            {[
              { label: 'Document type', value: document.type },
              { label: 'File size', value: formatBytes(document.sizeBytes) },
              { label: 'Pages', value: `${document.pages}` },
              {
                label: 'Avg. confidence',
                value: extraction.ready ? formatPercent(extraction.averageConfidence) : 'Pending',
              },
            ].map((item) => (
              <div key={item.label} className="rounded-lg border border-slate-200 bg-slate-50/60 px-3 py-2.5">
                <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                  {item.label}
                </p>
                <p className="mt-1 truncate text-[14px] font-bold text-slate-900">{item.value}</p>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="rounded-lg border border-slate-200">
              <div className="border-b border-slate-100 px-3.5 py-2.5">
                <h3 className="section-title">Processing timeline</h3>
                <p className="mt-0.5 text-[11px] text-slate-500">
                  {formatNumber(extraction.fields.length)} fields in the extraction schema
                </p>
              </div>
              <ol className="space-y-0 px-3.5 py-2">
                {timeline.map((step, index) => {
                  const isLast = index === timeline.length - 1;
                  return (
                    <li key={step.title} className="relative flex gap-3 pb-3.5 last:pb-1">
                      {!isLast && (
                        <span className="absolute left-[11px] top-[24px] h-[calc(100%-18px)] w-px bg-slate-200" />
                      )}
                      <span
                        className={cn(
                          'relative z-10 mt-0.5 flex h-[23px] w-[23px] shrink-0 items-center justify-center rounded-full border',
                          step.state === 'done' && 'border-emerald-200 bg-emerald-50 text-emerald-600',
                          step.state === 'active' && 'border-blue-200 bg-blue-50 text-blue-600',
                          step.state === 'warning' && 'border-amber-200 bg-amber-50 text-amber-600',
                          step.state === 'failed' && 'border-red-200 bg-red-50 text-red-600',
                          step.state === 'pending' && 'border-slate-200 bg-slate-50 text-slate-400',
                        )}
                      >
                        {step.state === 'done' && <CheckCircle2 size={13} />}
                        {step.state === 'active' && <Clock size={13} />}
                        {step.state === 'warning' && <AlertTriangle size={13} />}
                        {step.state === 'failed' && <XCircle size={13} />}
                        {step.state === 'pending' && <span className="h-1.5 w-1.5 rounded-full bg-slate-300" />}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-baseline justify-between gap-2">
                          <p className="text-[12px] font-semibold text-slate-800">{step.title}</p>
                          <span className="shrink-0 text-[10px] font-medium text-slate-400">
                            {step.meta}
                          </span>
                        </div>
                        <p className="mt-0.5 text-[11px] leading-snug text-slate-500">
                          {step.description}
                        </p>
                      </div>
                    </li>
                  );
                })}
              </ol>
            </div>

            <div className="rounded-lg border border-slate-200">
              <div className="border-b border-slate-100 px-3.5 py-2.5">
                <h3 className="section-title">Verification checks</h3>
                <p className="mt-0.5 text-[11px] text-slate-500">
                  Simulated results for this demo record
                </p>
              </div>
              <ul className="divide-y divide-slate-100 px-3.5 py-1">
                {checks.map((check) => (
                  <li key={check.label} className="flex items-start justify-between gap-3 py-2">
                    <div className="min-w-0">
                      <p className="text-[11.5px] font-semibold text-slate-800">{check.label}</p>
                      <p className="mt-0.5 text-[10.5px] leading-snug text-slate-500">{check.detail}</p>
                    </div>
                    <span
                      className={cn(
                        'mt-0.5 inline-flex shrink-0 items-center gap-1 rounded-full border px-1.5 py-0.5 text-[9.5px] font-semibold uppercase tracking-wide',
                        check.state === 'passed' && 'border-emerald-200 bg-emerald-50 text-emerald-700',
                        check.state === 'warning' && 'border-amber-200 bg-amber-50 text-amber-700',
                        check.state === 'failed' && 'border-red-200 bg-red-50 text-red-700',
                        check.state === 'pending' && 'border-slate-200 bg-slate-50 text-slate-500',
                      )}
                    >
                      {check.state === 'passed' && 'Pass'}
                      {check.state === 'warning' && 'Review'}
                      {check.state === 'failed' && 'Fail'}
                      {check.state === 'pending' && 'Wait'}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          </div>

          <div className="rounded-lg border border-slate-200">
            <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-3.5 py-2.5">
              <div>
                <h3 className="section-title">Extracted fields snapshot</h3>
                <p className="mt-0.5 text-[11px] text-slate-500">
                  {extraction.ready
                    ? `${extraction.fields.length - flagged} validated · ${flagged} flagged`
                    : 'Extraction is still pending'}
                </p>
              </div>
              <Link
                to={extractionLink}
                onClick={onClose}
                className="inline-flex items-center gap-1 text-[11.5px] font-semibold text-blue-700 hover:text-blue-800"
              >
                Open extraction
                <ScanText size={13} />
              </Link>
            </div>
            <div className="grid grid-cols-1 gap-x-5 gap-y-2 px-3.5 py-3 sm:grid-cols-2">
              {extraction.fields.slice(0, 6).map((field) => (
                <div key={field.id} className="flex items-start justify-between gap-3 border-b border-slate-100 pb-2 last:border-0">
                  <div className="min-w-0">
                    <p className="text-[10.5px] text-slate-500">{field.label}</p>
                    <p className="truncate text-[12px] font-semibold text-slate-800">{field.value}</p>
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-1">
                    <span className="text-[10.5px] font-semibold tabular-nums text-slate-500">
                      {field.status === 'pending' ? '—' : formatPercent(field.confidence)}
                    </span>
                    <ExtractionBadge status={field.status} />
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </Modal>
  );
}
