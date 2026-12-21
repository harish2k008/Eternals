import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  ChevronDown,
  Clock,
  Eye,
  Gauge,
  Info,
  Layers,
  ScanText,
  ShieldCheck,
} from 'lucide-react';
import { useApp } from '../hooks/useApp';
import { buildExtraction } from '../data/extraction';
import { Card } from '../components/common/Card';
import { EmptyState } from '../components/common/EmptyState';
import { ExtractionBadge, StatusBadge } from '../components/common/Badge';
import { Toggle } from '../components/common/Toggle';
import { DocumentTypeIcon } from '../components/common/DocumentTypeIcon';
import { DocumentPreview } from '../components/documents/DocumentPreview';
import { cn } from '../utils/cn';
import { formatNumber, formatPercent } from '../utils/format';

const linkButtonClass =
  'inline-flex h-8 items-center justify-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 shadow-[0_1px_2px_rgba(15,23,42,0.03)] transition hover:border-slate-300 hover:bg-slate-50';

function confidenceTone(confidence: number) {
  if (confidence >= 95) return { text: 'text-emerald-600', bar: 'bg-emerald-500' };
  if (confidence >= 85) return { text: 'text-amber-600', bar: 'bg-amber-500' };
  return { text: 'text-red-600', bar: 'bg-red-500' };
}

function validationSummary(status: string) {
  if (status === 'verified') {
    return {
      label: 'Passed',
      tone: 'border-emerald-200 bg-emerald-50 text-emerald-700',
      detail: 'All checks passed.',
    };
  }
  if (status === 'pending_review') {
    return {
      label: 'Needs review',
      tone: 'border-amber-200 bg-amber-50 text-amber-700',
      detail: 'Sent to the Review Center.',
    };
  }
  if (status === 'failed') {
    return {
      label: 'Failed',
      tone: 'border-red-200 bg-red-50 text-red-700',
      detail: 'Manual correction needed.',
    };
  }
  return {
    label: 'Pending',
    tone: 'border-slate-200 bg-slate-50 text-slate-600',
    detail: 'Waiting for extraction.',
  };
}

export default function ExtractionPage() {
  const { documents } = useApp();
  const [searchParams, setSearchParams] = useSearchParams();
  const docParam = searchParams.get('doc');

  const selectedDoc = useMemo(
    () =>
      documents.find((doc) => doc.id === docParam) ??
      documents.find((doc) => doc.id === 'doc-0001') ??
      documents[0],
    [documents, docParam],
  );
  const selectedDocId = selectedDoc?.id ?? '';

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

  const extraction = useMemo(
    () => (selectedDoc ? buildExtraction(selectedDoc) : null),
    [selectedDoc],
  );

  const [selectedFieldId, setSelectedFieldId] = useState<string | null>(
    extraction?.fields[0]?.id ?? null,
  );
  const [showRegions, setShowRegions] = useState(true);

  useEffect(() => {
    if (!extraction) return;
    setSelectedFieldId(extraction.fields[0]?.id ?? null);
    setShowRegions(true);
    // Only reset when the chosen document changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedDocId]);

  if (!selectedDoc || !extraction) {
    return (
      <Card title="Extraction Results">
        <p className="text-[12px] text-slate-500">No documents are available to inspect.</p>
      </Card>
    );
  }

  const summary = validationSummary(selectedDoc.status);
  const ready = extraction.ready;

  const selectDocument = (id: string) => {
    setSearchParams({ doc: id }, { replace: true });
  };

  const selectField = (fieldId: string) => {
    setSelectedFieldId(fieldId);
    setShowRegions(true);
  };

  return (
    <div className="space-y-3.5">
      <Card bodyClassName="p-0">
        <div className="flex flex-col gap-3 p-4 xl:flex-row xl:items-center xl:justify-between">
          <div className="flex min-w-0 flex-col gap-2.5 sm:flex-row sm:items-center">
            <div className="flex min-w-0 items-center gap-2.5">
              <DocumentTypeIcon type={selectedDoc.type} size="md" />
              <div className="min-w-0">
                <label
                  htmlFor="extraction-document"
                  className="block text-[10px] font-semibold uppercase tracking-[0.08em] text-slate-400"
                >
                  Document
                </label>
                <div className="relative mt-0.5">
                  <select
                    id="extraction-document"
                    value={selectedDoc.id}
                    onChange={(event) => selectDocument(event.target.value)}
                    className="h-7 max-w-[260px] cursor-pointer appearance-none truncate rounded-md border border-slate-200 bg-white pl-2 pr-7 text-[12.5px] font-semibold text-slate-800 transition focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/15 sm:max-w-[320px]"
                  >
                    {selectorDocs.map((doc) => (
                      <option key={doc.id} value={doc.id}>
                        {doc.name} · {doc.type}
                        {doc.status === 'pending_review' ? ' · needs review' : ''}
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
              <StatusBadge status={selectedDoc.status} />
              <span className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10.5px] font-medium text-slate-500">
                {selectedDoc.id}
              </span>
              <span className="inline-flex items-center gap-1 rounded-full border border-violet-200 bg-violet-50 px-2 py-0.5 text-[10.5px] font-semibold text-violet-700">
                Demo extraction
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <label className="flex cursor-pointer items-center gap-2 text-[11.5px] font-medium text-slate-600">
              <Toggle
                checked={showRegions}
                onChange={setShowRegions}
                disabled={!ready}
                label="Highlight extraction regions"
              />
              Highlight regions
            </label>
            <Link
              to={`/documents?doc=${selectedDoc.id}`}
              className={linkButtonClass}
            >
              <Eye size={13} />
              Source details
            </Link>
            {selectedDoc.status === 'pending_review' && (
              <Link
                to={`/review?doc=${selectedDoc.id}`}
                className="inline-flex h-8 items-center justify-center gap-1.5 rounded-md border border-amber-200 bg-amber-50 px-3 text-xs font-semibold text-amber-700 transition hover:border-amber-300 hover:bg-amber-100"
              >
                <AlertTriangle size={13} />
                Review flagged fields
              </Link>
            )}
            {selectedDoc.status === 'processing' && (
              <Link
                to={`/pipeline?doc=${selectedDoc.id}`}
                className="inline-flex h-8 items-center justify-center gap-1.5 rounded-md bg-blue-600 px-3 text-xs font-semibold text-white shadow-sm shadow-blue-600/20 transition hover:bg-blue-700"
              >
                <ScanText size={13} />
                Open in pipeline
              </Link>
            )}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-px border-t border-slate-100 bg-slate-100 lg:grid-cols-4">
          {[
            {
              label: 'Fields extracted',
              value: ready ? formatNumber(extraction.fields.length) : '—',
              hint: ready ? `${extraction.groups.length} data groups` : 'Waiting for extraction',
              icon: Layers,
              tile: 'border-blue-100 bg-blue-50 text-blue-600',
            },
            {
              label: 'Average confidence',
              value: ready ? formatPercent(extraction.averageConfidence) : '—',
              hint: 'Auto-approval threshold 92%',
              icon: Gauge,
              tile: 'border-emerald-100 bg-emerald-50 text-emerald-600',
            },
            {
              label: 'Flagged fields',
              value: ready ? formatNumber(extraction.flaggedCount) : '—',
              hint:
                ready && extraction.flaggedCount > 0
                  ? 'Below threshold or mismatched'
                  : 'No exceptions detected',
              icon: AlertTriangle,
              tile:
                ready && extraction.flaggedCount > 0
                  ? 'border-amber-100 bg-amber-50 text-amber-600'
                  : 'border-slate-200 bg-slate-50 text-slate-500',
            },
            {
              label: 'Validation status',
              value: summary.label,
              hint: summary.detail,
              icon: ShieldCheck,
              tile:
                selectedDoc.status === 'verified'
                  ? 'border-emerald-100 bg-emerald-50 text-emerald-600'
                  : selectedDoc.status === 'pending_review'
                    ? 'border-amber-100 bg-amber-50 text-amber-600'
                    : selectedDoc.status === 'failed'
                      ? 'border-red-100 bg-red-50 text-red-600'
                      : 'border-slate-200 bg-slate-50 text-slate-500',
            },
          ].map((item) => {
            const Icon = item.icon;
            return (
              <div key={item.label} className="flex items-start gap-2.5 bg-white px-4 py-3">
                <span
                  className={cn(
                    'mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md border',
                    item.tile,
                  )}
                >
                  <Icon size={14} />
                </span>
                <div className="min-w-0">
                  <p className="text-[10px] font-semibold uppercase tracking-[0.07em] text-slate-400">
                    {item.label}
                  </p>
                  <p className="mt-0.5 truncate text-[15px] font-bold leading-tight text-slate-900">
                    {item.value}
                  </p>
                  <p className="mt-0.5 truncate text-[10.5px] text-slate-500" title={item.hint}>
                    {item.hint}
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      </Card>

      <div className="grid grid-cols-1 gap-3.5 xl:grid-cols-12">
        <div className="min-w-0 xl:col-span-5">
          <Card
            className="xl:sticky xl:top-[80px]"
            title="Source document"
            subtitle={`${selectedDoc.name} · Page 1 of ${selectedDoc.pages}`}
            actions={
              <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] font-medium text-slate-500">
                <Info size={11} />
                Synthetic preview
              </span>
            }
            bodyClassName="px-3 pb-3 pt-3 sm:px-4 sm:pb-4"
            footer={
              ready ? (
                <>
                  <span className="inline-flex items-center gap-1.5">
                    <ScanText size={13} className="text-slate-400" />
                    Click a highlighted region or a field to link source and value.
                  </span>
                  <span className="inline-flex items-center gap-2">
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" /> Validated
                    <span className="h-1.5 w-1.5 rounded-full bg-amber-500" /> Review
                    <span className="h-1.5 w-1.5 rounded-full bg-red-500" /> Mismatch
                  </span>
                </>
              ) : (
                <span className="inline-flex items-center gap-1.5">
                  <Clock size={13} className="text-slate-400" />
                  Extraction has not started for this document.
                </span>
              )
            }
          >
            <div className="rounded-lg border border-slate-200 bg-slate-100/80 p-3 sm:p-5">
              <div className="mx-auto max-w-[470px]">
                <DocumentPreview
                  document={selectedDoc}
                  fields={extraction.fields}
                  selectedFieldId={selectedFieldId}
                  onSelectField={ready && showRegions ? selectField : undefined}
                  showRegions={ready && showRegions}
                />
              </div>
            </div>
            {ready && (
              <p className="mt-2.5 text-center text-[10.5px] text-slate-500">
                {selectedFieldId
                  ? `Region ${extraction.fields.find((field) => field.id === selectedFieldId)?.regionId ?? '—'} is linked to the selected field.`
                  : 'Select a field on the right to highlight its extraction region.'}
              </p>
            )}
          </Card>
        </div>

        <div className="min-w-0 xl:col-span-7">
          <Card
            title="Extracted data"
            subtitle={`${selectedDoc.type} schema · ${selectedDoc.vendor ?? 'Unassigned vendor'}`}
            actions={
              <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10.5px] font-semibold text-slate-600">
                {ready ? `${extraction.fields.length} fields` : 'Pending'}
              </span>
            }
            bodyClassName="p-0"
            footer={
              <>
                <span>Confidence scores and validation flags come from synthetic demo data.</span>
                <span className="font-medium text-slate-400">Threshold: 92%</span>
              </>
            }
          >
            {!ready ? (
              <EmptyState
                icon={ScanText}
                title="Extraction results are not ready"
                description="This document is still processing. Run the demo pipeline to generate a simulated extraction and return to this page."
                action={
                  <Link
                    to={`/pipeline?doc=${selectedDoc.id}`}
                    className="inline-flex h-8 items-center gap-1.5 rounded-md bg-blue-600 px-3 text-xs font-semibold text-white shadow-sm transition hover:bg-blue-700"
                  >
                    Open processing pipeline
                  </Link>
                }
              />
            ) : (
              <>
                <div className="border-b border-slate-100 px-4 py-3">
                  {extraction.flaggedCount === 0 ? (
                    <div className="flex flex-col gap-2 rounded-md border border-emerald-200 bg-emerald-50/70 px-3 py-2.5 sm:flex-row sm:items-center sm:justify-between">
                      <div className="flex items-start gap-2">
                        <ShieldCheck size={15} className="mt-0.5 shrink-0 text-emerald-600" />
                        <div>
                          <p className="text-[11.5px] font-semibold text-emerald-800">
                            All fields passed validation
                          </p>
                          <p className="mt-0.5 text-[10.5px] leading-snug text-emerald-700">
                            Every extracted field met the confidence threshold and format rules.
                          </p>
                        </div>
                      </div>
                      <Link
                        to="/validation"
                        className="inline-flex h-7 shrink-0 items-center justify-center rounded-md border border-emerald-200 bg-white px-2.5 text-[11px] font-semibold text-emerald-700 transition hover:bg-emerald-50"
                      >
                        Compare documents
                      </Link>
                    </div>
                  ) : (
                    <div className="flex flex-col gap-2 rounded-md border border-amber-200 bg-amber-50/70 px-3 py-2.5 sm:flex-row sm:items-center sm:justify-between">
                      <div className="flex items-start gap-2">
                        <AlertTriangle size={15} className="mt-0.5 shrink-0 text-amber-600" />
                        <div>
                          <p className="text-[11.5px] font-semibold text-amber-900">
                            {extraction.flaggedCount} field{extraction.flaggedCount === 1 ? '' : 's'} need
                            human confirmation
                          </p>
                          <p className="mt-0.5 text-[10.5px] leading-snug text-amber-800">
                            Select a flagged field to see its region, mismatch note and suggested value.
                          </p>
                        </div>
                      </div>
                      <Link
                        to={`/review?doc=${selectedDoc.id}`}
                        className="inline-flex h-7 shrink-0 items-center justify-center rounded-md bg-ink px-2.5 text-[11px] font-semibold text-white transition hover:bg-slate-800"
                      >
                        Open Review Center
                      </Link>
                    </div>
                  )}
                </div>

                <div className="divide-y divide-slate-100">
                  {extraction.groups.map((group) => (
                    <div key={group.name} className="px-4 py-3">
                      <div className="mb-1.5 flex items-center justify-between gap-3">
                        <p className="text-[10px] font-semibold uppercase tracking-[0.09em] text-slate-400">
                          {group.name}
                        </p>
                        <span className="text-[10px] text-slate-400">
                          {group.fields.length} field{group.fields.length === 1 ? '' : 's'}
                        </span>
                      </div>
                      <div className="space-y-0.5">
                        {group.fields.map((field) => {
                          const active = selectedFieldId === field.id;
                          const tone = confidenceTone(field.confidence);
                          return (
                            <button
                              key={field.id}
                              type="button"
                              onClick={() => selectField(field.id)}
                              aria-pressed={active}
                              className={cn(
                                'grid w-full grid-cols-1 gap-2 rounded-md border px-2.5 py-2 text-left transition sm:grid-cols-[minmax(0,1fr)_140px_92px] sm:items-center sm:gap-3',
                                active
                                  ? 'border-blue-300 bg-blue-50/60 ring-1 ring-blue-500/10'
                                  : 'border-transparent hover:border-slate-200 hover:bg-slate-50/80',
                              )}
                            >
                              <div className="min-w-0">
                                <p className="flex items-center gap-1.5 text-[10.5px] font-medium text-slate-500">
                                  {field.label}
                                  <span className="font-mono text-[9px] text-slate-400">
                                    {field.regionId}
                                  </span>
                                  {active && (
                                    <span className="rounded bg-blue-100 px-1 py-px text-[9px] font-semibold text-blue-700">
                                      Selected
                                    </span>
                                  )}
                                </p>
                                <p className="mt-0.5 truncate text-[13px] font-semibold text-slate-900">
                                  {field.value}
                                </p>
                                {field.note && (
                                  <p
                                    className={cn(
                                      'mt-0.5 text-[10.5px] leading-snug',
                                      field.status === 'error' ? 'text-red-600' : 'text-amber-700',
                                    )}
                                  >
                                    {field.note}
                                    {field.suggestedValue && (
                                      <>
                                        {' '}
                                        <span className="font-semibold text-slate-600">
                                          Suggested: {field.suggestedValue}
                                        </span>
                                      </>
                                    )}
                                  </p>
                                )}
                              </div>

                              <div>
                                <div className="flex items-center justify-between gap-2 text-[10px]">
                                  <span className="text-slate-400">Confidence</span>
                                  <span className={cn('font-semibold tabular-nums', tone.text)}>
                                    {formatPercent(field.confidence)}
                                  </span>
                                </div>
                                <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-slate-100">
                                  <div
                                    className={cn('h-full rounded-full transition-all', tone.bar)}
                                    style={{ width: `${field.confidence}%` }}
                                  />
                                </div>
                              </div>

                              <div className="flex sm:justify-end">
                                <ExtractionBadge status={field.status} />
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}

