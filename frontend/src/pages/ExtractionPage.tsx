import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  Bug,
  Check,
  CheckCircle2,
  ChevronDown,
  Edit3,
  Eye,
  Gauge,
  Layers,
  Loader2,
  Save,
  ScanText,
  ShieldCheck,
  X,
  XCircle,
} from 'lucide-react';
import {
  DOCUMENT_TYPES,
  type DocumentType,
  type ExtractionResult,
  type ValidationPayload,
} from '../types';
import { useApp } from '../hooks/useApp';
import { documentsService } from '../services/documentsService';
import { Card } from '../components/common/Card';
import { Button } from '../components/common/Button';
import { EmptyState } from '../components/common/EmptyState';
import { ExtractionBadge, StatusBadge } from '../components/common/Badge';
import { Toggle } from '../components/common/Toggle';
import { DocumentTypeIcon } from '../components/common/DocumentTypeIcon';
import { cn } from '../utils/cn';
import { formatNumber, formatPercent } from '../utils/format';

function confidenceTone(confidence: number) {
  if (confidence >= 92) return { text: 'text-emerald-600', bar: 'bg-emerald-500' };
  if (confidence >= 80) return { text: 'text-amber-600', bar: 'bg-amber-500' };
  return { text: 'text-red-600', bar: 'bg-red-500' };
}

export default function ExtractionPage() {
  const { documents, updateDocumentCategory, refreshDocuments, toast } = useApp();
  const [searchParams, setSearchParams] = useSearchParams();
  const docParam = searchParams.get('doc');

  const selectedDoc = useMemo(
    () => documents.find((doc) => doc.id === docParam) ?? documents[0] ?? null,
    [documents, docParam],
  );
  const selectedDocId = selectedDoc?.id ?? '';

  const [extraction, setExtraction] = useState<ExtractionResult | null>(null);
  const [validation, setValidation] = useState<ValidationPayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showRawOutput, setShowRawOutput] = useState(false);

  const [editingFieldId, setEditingFieldId] = useState<string | null>(null);
  const [editValue, setEditValue] = useState('');
  const [savingField, setSavingField] = useState(false);

  const [categoryDraft, setCategoryDraft] = useState<DocumentType>('Other');
  const [savingCategory, setSavingCategory] = useState(false);

  const loadData = useCallback(async (docId: string) => {
    if (!docId) return;
    setLoading(true);
    setError(null);
    try {
      const [ext, val] = await Promise.all([
        documentsService.getExtraction(docId),
        documentsService.getValidation(docId),
      ]);
      setExtraction(ext);
      setValidation(val);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load extraction results.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!selectedDocId) {
      setExtraction(null);
      setValidation(null);
      return;
    }
    setEditingFieldId(null);
    void loadData(selectedDocId);
  }, [selectedDocId, loadData]);

  useEffect(() => {
    if (selectedDoc) setCategoryDraft(selectedDoc.type);
  }, [selectedDoc?.id, selectedDoc?.type]);

  const handleSaveField = async (fieldId: string) => {
    if (!selectedDoc) return;
    setSavingField(true);
    try {
      const res = await documentsService.patchField(
        selectedDoc.id,
        fieldId,
        editValue.trim() ? editValue.trim() : null,
      );
      setExtraction(res.extraction);
      setEditingFieldId(null);
      await Promise.all([refreshDocuments(), loadData(selectedDoc.id)]);
      toast('Field updated and validation re-run.', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to save field correction.', 'error');
    } finally {
      setSavingField(false);
    }
  };

  const handleCategorySave = async () => {
    if (!selectedDoc) return;
    const changed = categoryDraft !== selectedDoc.type;
    if (!changed && !selectedDoc.classificationNeedsReview) return;
    setSavingCategory(true);
    try {
      await updateDocumentCategory(
        selectedDoc.id,
        categoryDraft,
        changed
          ? `Category corrected from ${selectedDoc.type} to ${categoryDraft}.`
          : `Category confirmed as ${categoryDraft}.`,
        changed,
      );
      await loadData(selectedDoc.id);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to update category.', 'error');
    } finally {
      setSavingCategory(false);
    }
  };

  if (!selectedDoc) {
    return (
      <Card title="Extraction Results">
        <EmptyState
          icon={ScanText}
          title="No documents available"
          description="Upload a document to view real Gemini-extracted fields, evidence quotes, and validation results."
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

  const ready = Boolean(extraction?.ready);

  return (
    <div className="space-y-3.5">
      <Card bodyClassName="p-0">
        <div className="flex flex-col gap-3 p-4 xl:flex-row xl:items-center xl:justify-between">
          <div className="flex min-w-0 flex-wrap items-center gap-2.5">
            <DocumentTypeIcon type={selectedDoc.type} size="md" />
            <div className="min-w-0">
              <label htmlFor="extraction-document" className="block text-[10px] font-semibold uppercase tracking-[0.08em] text-slate-400">
                Document
              </label>
              <div className="relative mt-0.5">
                <select
                  id="extraction-document"
                  value={selectedDoc.id}
                  onChange={(e) => setSearchParams({ doc: e.target.value }, { replace: true })}
                  className="h-7 max-w-[260px] cursor-pointer appearance-none truncate rounded-md border border-slate-200 bg-white pl-2 pr-7 text-[12.5px] font-semibold text-slate-800 sm:max-w-[340px]"
                >
                  {documents.map((doc) => (
                    <option key={doc.id} value={doc.id}>
                      {doc.name} · {doc.type}
                    </option>
                  ))}
                </select>
                <ChevronDown size={13} className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-slate-400" />
              </div>
            </div>
            <StatusBadge status={selectedDoc.status} />
            {extraction?.model && (
              <span className="inline-flex items-center rounded-full border border-blue-200 bg-blue-50 px-2 py-0.5 text-[10.5px] font-semibold text-blue-700">
                {extraction.model}
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <label className="flex cursor-pointer items-center gap-2 text-[11.5px] font-medium text-slate-600">
              <Toggle checked={showRawOutput} onChange={setShowRawOutput} disabled={!ready} label="Show raw AI JSON" />
              <Bug size={13} className="text-slate-400" />
              Raw AI JSON
            </label>
            <Link
              to={`/documents?doc=${selectedDoc.id}`}
              className="inline-flex h-8 items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <Eye size={13} />
              Source
            </Link>
            <Link
              to={`/pipeline?doc=${selectedDoc.id}`}
              className="inline-flex h-8 items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <ScanText size={13} />
              Pipeline
            </Link>
          </div>
        </div>

        <div className="flex flex-col gap-2 border-t border-slate-100 bg-slate-50/70 px-4 py-2.5 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0 text-[11.5px] text-slate-600">
            <span className="font-semibold text-slate-800">Category:</span> {selectedDoc.type}
            {selectedDoc.classificationConfidence !== null && selectedDoc.classificationConfidence !== undefined && (
              <span className="ml-1.5 text-slate-500">
                ({selectedDoc.classificationConfidence.toFixed(0)}% · {selectedDoc.classificationSource ?? 'auto'})
              </span>
            )}
            {selectedDoc.classificationReason && (
              <p className="mt-0.5 text-[11px] text-slate-500">{selectedDoc.classificationReason}</p>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <select
              value={categoryDraft}
              onChange={(e) => setCategoryDraft(e.target.value as DocumentType)}
              aria-label="Correct document category"
              className="h-7 rounded-md border border-slate-200 bg-white px-2 text-[11.5px] font-medium text-slate-700"
            >
              {DOCUMENT_TYPES.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
            <Button
              variant="outline"
              size="sm"
              onClick={handleCategorySave}
              disabled={savingCategory || (categoryDraft === selectedDoc.type && !selectedDoc.classificationNeedsReview)}
              leftIcon={savingCategory ? <Loader2 size={12} className="animate-spin" /> : <Check size={12} />}
            >
              {categoryDraft !== selectedDoc.type ? 'Update & re-extract' : 'Confirm'}
            </Button>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-px border-t border-slate-100 bg-slate-100 lg:grid-cols-4">
          {[
            {
              label: 'Fields extracted',
              value: ready ? formatNumber(extraction?.fields.length ?? 0) : '—',
              hint: ready ? `${extraction?.groups.length ?? 0} groups · v${extraction?.version ?? 1}` : 'Waiting for extraction',
              icon: Layers,
            },
            {
              label: 'Average confidence',
              value: ready ? formatPercent(extraction?.averageConfidence ?? 0) : '—',
              hint: ready ? `${extraction?.textLength ?? 0} chars extracted` : 'Pending',
              icon: Gauge,
            },
            {
              label: 'Flagged fields',
              value: ready ? formatNumber(extraction?.flaggedCount ?? 0) : '—',
              hint: ready && (extraction?.flaggedCount ?? 0) > 0 ? 'Needs review or correction' : 'No exceptions',
              icon: AlertTriangle,
            },
            {
              label: 'Validation',
              value: validation?.verification ?? selectedDoc.verification,
              hint: validation?.ready ? `${validation.results.length} rules checked` : 'Pending',
              icon: ShieldCheck,
            },
          ].map((tile) => {
            const Icon = tile.icon;
            return (
              <div key={tile.label} className="flex items-start justify-between gap-2 bg-white px-4 py-3">
                <div>
                  <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">{tile.label}</p>
                  <p className="mt-1 text-[18px] font-bold capitalize text-slate-900">{tile.value}</p>
                  <p className="mt-0.5 text-[10.5px] text-slate-500">{tile.hint}</p>
                </div>
                <Icon size={16} className="mt-1 text-slate-400" />
              </div>
            );
          })}
        </div>
      </Card>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-[12px] text-red-700">
          {error}
        </div>
      )}

      {loading ? (
        <Card bodyClassName="flex items-center justify-center py-12 text-[12px] text-slate-500">
          <Loader2 size={16} className="mr-2 animate-spin text-blue-600" />
          Loading extraction results…
        </Card>
      ) : !ready || !extraction ? (
        <Card>
          <EmptyState
            icon={ScanText}
            title={selectedDoc.status === 'failed' ? 'Extraction failed' : 'Extraction not ready yet'}
            description={
              selectedDoc.status === 'failed'
                ? selectedDoc.errorMessage ?? 'Open the pipeline to inspect the error and retry processing.'
                : 'This document is still moving through the pipeline. Open Pipeline to track real-time stage progress.'
            }
            action={
              <Link
                to={`/pipeline?doc=${selectedDoc.id}`}
                className="inline-flex h-8 items-center gap-1.5 rounded-md bg-blue-600 px-3 text-xs font-semibold text-white transition hover:bg-blue-700"
              >
                Open in pipeline
              </Link>
            }
          />
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-3.5 xl:grid-cols-12">
          <div className="space-y-3.5 xl:col-span-8">
            {extraction.groups.map((group) => (
              <Card key={group.name} title={group.name} bodyClassName="divide-y divide-slate-100 p-0">
                {group.fields.map((field) => {
                  const tone = confidenceTone(field.confidence);
                  const isEditing = editingFieldId === field.id;
                  return (
                    <div key={field.id} className="px-4 py-3">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="text-[12px] font-semibold text-slate-800">{field.label}</p>
                            <ExtractionBadge status={field.status} />
                            {field.correctedBy && (
                              <span className="rounded bg-blue-50 px-1.5 py-0.5 text-[10px] font-medium text-blue-700">
                                Corrected by {field.correctedBy}
                              </span>
                            )}
                          </div>
                          {isEditing ? (
                            <div className="mt-2 flex flex-wrap items-center gap-2">
                              <input
                                value={editValue}
                                onChange={(e) => setEditValue(e.target.value)}
                                className="input h-8 max-w-sm flex-1"
                                autoFocus
                              />
                              <Button
                                variant="primary"
                                size="sm"
                                onClick={() => void handleSaveField(field.id)}
                                disabled={savingField}
                                leftIcon={<Save size={12} />}
                              >
                                Save
                              </Button>
                              <Button variant="ghost" size="sm" onClick={() => setEditingFieldId(null)}>
                                <X size={13} />
                              </Button>
                            </div>
                          ) : (
                            <p className="mt-1 text-[13px] font-medium text-slate-900">
                              {field.value || <span className="italic text-slate-400">Not found</span>}
                            </p>
                          )}
                          {field.evidence && (
                            <p className="mt-1 text-[11px] text-slate-500">
                              Evidence (p.{field.page ?? 1}): “{field.evidence}”
                            </p>
                          )}
                          {field.note && (
                            <p className="mt-0.5 text-[11px] text-amber-700">{field.note}</p>
                          )}
                          {field.suggestedValue && (
                            <p className="mt-0.5 text-[11px] text-blue-700">
                              Suggested value: <span className="font-semibold">{field.suggestedValue}</span>
                            </p>
                          )}
                        </div>

                        <div className="flex shrink-0 items-center gap-3">
                          <div className="w-20 text-right">
                            <p className={cn('text-[11.5px] font-semibold tabular-nums', tone.text)}>
                              {field.confidence.toFixed(0)}%
                            </p>
                            <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-slate-100">
                              <div className={cn('h-full rounded-full', tone.bar)} style={{ width: `${Math.min(100, field.confidence)}%` }} />
                            </div>
                          </div>
                          {!isEditing && (
                            <button
                              type="button"
                              onClick={() => {
                                setEditingFieldId(field.id);
                                setEditValue(field.value);
                              }}
                              className="rounded p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                              title="Correct value"
                            >
                              <Edit3 size={13} />
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </Card>
            ))}

            {showRawOutput && (
              <Card title="Raw AI extraction output (Debug)" bodyClassName="p-3">
                <pre className="max-h-[380px] overflow-auto rounded-md bg-slate-900 p-3 text-[11px] text-slate-100">
                  {JSON.stringify(extraction.rawOutput ?? extraction, null, 2)}
                </pre>
              </Card>
            )}
          </div>

          <div className="space-y-3.5 xl:col-span-4">
            {extraction.summary && (
              <Card title="Document summary" bodyClassName="p-3.5 text-[12px] leading-relaxed text-slate-600">
                {extraction.summary}
              </Card>
            )}

            <Card title="Validation checks" bodyClassName="divide-y divide-slate-100 p-0">
              {validation?.results && validation.results.length > 0 ? (
                validation.results.map((row) => (
                  <div key={row.id} className="flex items-start gap-2.5 px-3.5 py-2.5 text-[11.5px]">
                    {row.passed ? (
                      <CheckCircle2 size={14} className="mt-0.5 shrink-0 text-emerald-600" />
                    ) : row.severity === 'error' ? (
                      <XCircle size={14} className="mt-0.5 shrink-0 text-red-600" />
                    ) : (
                      <AlertTriangle size={14} className="mt-0.5 shrink-0 text-amber-600" />
                    )}
                    <div>
                      <p className="font-semibold text-slate-800">{row.rule.replace(/_/g, ' ')}</p>
                      <p className="text-slate-500">{row.message}</p>
                    </div>
                  </div>
                ))
              ) : (
                <p className="px-3.5 py-5 text-center text-[11.5px] text-slate-500">No validation rules recorded.</p>
              )}
            </Card>
          </div>
        </div>
      )}
    </div>
  );
}
