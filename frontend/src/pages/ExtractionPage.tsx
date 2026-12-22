import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  Calculator,
  Check,
  CheckCircle2,
  ChevronDown,
  Download,
  Edit3,
  Eye,
  FileSpreadsheet,
  Loader2,
  RefreshCw,
  Save,
  ScanText,
  ShieldCheck,
  UserCheck,
  X,
  XCircle,
} from 'lucide-react';
import {
  DOCUMENT_TYPES,
  type DocumentType,
  type ExtractionFieldStatus,
  type ExtractionResult,
  type ValidationPayload,
} from '../types';
import { useApp } from '../hooks/useApp';
import { documentsService } from '../services/documentsService';
import { Card } from '../components/common/Card';
import { Badge, StatusBadge } from '../components/common/Badge';
import { Button } from '../components/common/Button';
import { EmptyState } from '../components/common/EmptyState';
import { DocumentTypeIcon } from '../components/common/DocumentTypeIcon';
import { cn } from '../utils/cn';
import { formatDateTime } from '../utils/format';

function fieldValidationBadge(status: ExtractionFieldStatus) {
  switch (status) {
    case 'validated':
      return {
        label: 'Valid',
        className: 'border-emerald-200 bg-emerald-50 text-emerald-700',
        dot: 'bg-emerald-500',
      };
    case 'warning':
      return {
        label: 'Needs review',
        className: 'border-amber-200 bg-amber-50 text-amber-700',
        dot: 'bg-amber-500',
      };
    case 'error':
      return {
        label: 'Mismatch / Invalid',
        className: 'border-red-200 bg-red-50 text-red-700',
        dot: 'bg-red-500',
      };
    case 'missing':
      return {
        label: 'Missing',
        className: 'border-red-200 bg-red-50 text-red-700',
        dot: 'bg-red-500',
      };
    default:
      return {
        label: 'Pending',
        className: 'border-slate-200 bg-slate-50 text-slate-600',
        dot: 'bg-slate-400',
      };
  }
}

function verificationHeadline(
  workflowState: string | undefined,
  humanReviewRequired: boolean | undefined,
  status: string,
) {
  if (workflowState === 'APPROVED') {
    return humanReviewRequired
      ? {
          label: 'Verified after human review',
          tone: 'border-emerald-200 bg-emerald-50 text-emerald-800',
          detail: 'All flagged items were reviewed, revalidated, and approved.',
        }
      : {
          label: 'Automatically verified',
          tone: 'border-emerald-200 bg-emerald-50 text-emerald-800',
          detail: 'Passed extraction reliability, quality, and validation checks without manual review.',
        };
  }
  if (workflowState === 'PENDING_REVIEW' || status === 'pending_review') {
    return {
      label: 'Awaiting human verification',
      tone: 'border-amber-200 bg-amber-50 text-amber-800',
      detail: 'Processing finished, but flagged fields or checks still require reviewer confirmation.',
    };
  }
  if (workflowState === 'VERIFICATION_FAILED') {
    return {
      label: 'Verification failed',
      tone: 'border-red-200 bg-red-50 text-red-800',
      detail: 'Required data or validation checks failed and must be corrected before approval.',
    };
  }
  if (workflowState === 'REJECTED') {
    return {
      label: 'Rejected',
      tone: 'border-red-200 bg-red-50 text-red-800',
      detail: 'A reviewer rejected this document.',
    };
  }
  return {
    label: status === 'failed' ? 'Processing failed' : 'Processing in progress',
    tone: status === 'failed' ? 'border-red-200 bg-red-50 text-red-800' : 'border-blue-200 bg-blue-50 text-blue-800',
    detail:
      status === 'failed'
        ? 'Inspect the Pipeline to see why processing stopped.'
        : 'Verification status will appear once processing finishes.',
  };
}

function formatNum(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  return value.toLocaleString('en-IN', { maximumFractionDigits: 2 });
}

export default function ExtractionPage() {
  const { documents, updateDocumentCategory, refreshDocuments, refreshActivities, toast } = useApp();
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
  const [refreshing, setRefreshing] = useState(false);
  const [exportingFormat, setExportingFormat] = useState<'csv' | 'xlsx' | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [editingFieldId, setEditingFieldId] = useState<string | null>(null);
  const [editValue, setEditValue] = useState('');
  const [savingField, setSavingField] = useState(false);

  const [categoryDraft, setCategoryDraft] = useState<DocumentType>('Other');
  const [savingCategory, setSavingCategory] = useState(false);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const refreshingRef = useRef(false);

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
      setError(err instanceof Error ? err.message : 'Unable to load final verification data.');
    } finally {
      setLoading(false);
    }
  }, []);

  const handleRefresh = useCallback(async () => {
    if (!selectedDocId || refreshingRef.current) return;
    refreshingRef.current = true;
    setRefreshing(true);
    try {
      await Promise.all([
        documentsService.getExtraction(selectedDocId).then(setExtraction),
        documentsService.getValidation(selectedDocId).then(setValidation),
        refreshDocuments(),
        refreshActivities(),
      ]);
      setError(null);
      toast('Final verification data refreshed.', 'info');
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to refresh verification data.';
      setError(message);
      toast(message, 'error');
    } finally {
      refreshingRef.current = false;
      setRefreshing(false);
    }
  }, [selectedDocId, refreshDocuments, refreshActivities, toast]);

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

  useEffect(() => {
    if (!selectedDocId) {
      setPreviewUrl(null);
      setPreviewError(null);
      return;
    }
    let active = true;
    let objectUrl: string | null = null;
    setPreviewUrl(null);
    setPreviewError(null);
    documentsService
      .fetchPreviewUrl(selectedDocId)
      .then((url) => {
        if (!active) {
          URL.revokeObjectURL(url);
          return;
        }
        objectUrl = url;
        setPreviewUrl(url);
      })
      .catch((err) => {
        if (!active) return;
        setPreviewError(err instanceof Error ? err.message : 'Unable to load original document preview.');
      });
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [selectedDocId]);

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

  const handleExport = async (format: 'csv' | 'xlsx') => {
    if (!selectedDoc || exportingFormat) return;
    setExportingFormat(format);
    try {
      const safeBase = selectedDoc.name.replace(/\.[^/.]+$/, '');
      await documentsService.exportDocument(
        selectedDoc.id,
        format,
        `${safeBase}-verified.${format}`,
      );
      toast(`Downloaded ${format.toUpperCase()} export.`, 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : `Unable to export ${format.toUpperCase()}.`, 'error');
    } finally {
      setExportingFormat(null);
    }
  };

  if (!selectedDoc) {
    return (
      <Card title="Final Verification">
        <EmptyState
          icon={ScanText}
          title="No documents available"
          description="Upload a document to inspect verified extracted data, mathematical checks, and export CSV or Excel files."
          action={
            <Link
              to="/upload"
              className="inline-flex h-8 items-center gap-1.5 rounded border border-ink bg-ink px-3 text-[12px] font-medium text-white transition-colors hover:bg-slate-800"
            >
              Upload document
            </Link>
          }
        />
      </Card>
    );
  }

  const ready = Boolean(extraction?.ready);
  const workflowState = extraction?.workflowState ?? selectedDoc.workflowState;
  const docStatus = extraction?.documentStatus ?? selectedDoc.rawStatus ?? selectedDoc.status;
  const isVerifiedForResults =
    workflowState === 'APPROVED' && (docStatus === 'completed' || selectedDoc.status === 'verified');
  const humanReviewRequired = extraction?.humanReviewRequired ?? selectedDoc.humanReviewRequired ?? false;
  const mathValidation = extraction?.mathValidation ?? null;
  const lineItems = extraction?.lineItems ?? [];
  const headline = verificationHeadline(workflowState, humanReviewRequired, selectedDoc.status);
  const imageQualityStatus = extraction?.imageQualityStatus ?? selectedDoc.imageQualityStatus;
  const imageQualityScore = extraction?.imageQualityScore ?? selectedDoc.imageQualityScore;
  const imageQualityIssues = extraction?.imageQualityIssues ?? selectedDoc.imageQualityIssues ?? [];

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
            <Button
              variant="outline"
              size="sm"
              disabled={!isVerifiedForResults || exportingFormat !== null}
              onClick={() => void handleExport('csv')}
              leftIcon={
                exportingFormat === 'csv' ? (
                  <Loader2 size={13} className="animate-spin" />
                ) : (
                  <Download size={13} />
                )
              }
            >
              Download CSV
            </Button>
            <Button
              variant="primary"
              size="sm"
              disabled={!isVerifiedForResults || exportingFormat !== null}
              onClick={() => void handleExport('xlsx')}
              leftIcon={
                exportingFormat === 'xlsx' ? (
                  <Loader2 size={13} className="animate-spin" />
                ) : (
                  <FileSpreadsheet size={13} />
                )
              }
            >
              Download Excel
            </Button>
            <Link
              to={`/documents?doc=${selectedDoc.id}`}
              className="inline-flex h-8 items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <Eye size={13} />
              Source
            </Link>
          </div>
        </div>

        {/* Distinct verification outcome banner */}
        <div className={cn('flex flex-wrap items-center justify-between gap-2 border-t px-4 py-2.5 text-[12px]', headline.tone)}>
          <div className="flex items-center gap-2">
            {workflowState === 'APPROVED' ? (
              <ShieldCheck size={15} className="shrink-0" />
            ) : workflowState === 'PENDING_REVIEW' || selectedDoc.status === 'pending_review' ? (
              <UserCheck size={15} className="shrink-0" />
            ) : (
              <AlertTriangle size={15} className="shrink-0" />
            )}
            <span>
              <strong className="font-semibold">{headline.label}:</strong> {headline.detail}
            </span>
          </div>
          {extraction?.finalVerifiedAt && (
            <span className="text-[11px] font-medium opacity-80">
              Verified {formatDateTime(extraction.finalVerifiedAt)}
            </span>
          )}
          {(workflowState === 'PENDING_REVIEW' || workflowState === 'VERIFICATION_FAILED') && (
            <Link
              to={`/review?doc=${selectedDoc.id}`}
              className="inline-flex items-center gap-1 rounded-md border border-current/25 bg-white/70 px-2.5 py-1 text-[11px] font-semibold hover:bg-white"
            >
              Open Human Verification →
            </Link>
          )}
        </div>

        {/* Category row */}
        <div className="flex flex-col gap-2 border-t border-slate-100 bg-slate-50/70 px-4 py-2.5 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0 text-[11.5px] text-slate-600">
            <span className="font-semibold text-slate-800">Document type:</span> {selectedDoc.type}
            {selectedDoc.classificationConfidence !== null && selectedDoc.classificationConfidence !== undefined && (
              <span className="ml-1.5 text-slate-500">
                ({selectedDoc.classificationConfidence.toFixed(0)}% reliability)
              </span>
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
              onClick={() => void handleCategorySave()}
              disabled={savingCategory || (categoryDraft === selectedDoc.type && !selectedDoc.classificationNeedsReview)}
              leftIcon={savingCategory ? <Loader2 size={12} className="animate-spin" /> : <Check size={12} />}
            >
              {categoryDraft !== selectedDoc.type ? 'Update & re-extract' : 'Confirm'}
            </Button>
          </div>
        </div>

        {/* Summary strip */}
        <div className="grid grid-cols-2 gap-px border-t border-slate-100 bg-slate-100 lg:grid-cols-4">
          <div className="bg-white px-4 py-3">
            <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Human verification</p>
            <p className="mt-1 text-[13.5px] font-bold text-slate-900">
              {humanReviewRequired
                ? workflowState === 'APPROVED'
                  ? 'Required · Completed'
                  : 'Required · Pending'
                : workflowState === 'APPROVED'
                  ? 'Not required'
                  : 'Pending checks'}
            </p>
            <p className="mt-0.5 text-[10.5px] text-slate-500">
              {humanReviewRequired ? 'Flagged items escalated to reviewer' : 'Risk-based automatic progression'}
            </p>
          </div>
          <div className="bg-white px-4 py-3">
            <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Math validation</p>
            <p
              className={cn(
                'mt-1 text-[13.5px] font-bold',
                !mathValidation?.applicable
                  ? 'text-slate-600'
                  : mathValidation.passed
                    ? 'text-emerald-700'
                    : 'text-red-700',
              )}
            >
              {!mathValidation?.applicable
                ? 'Not applicable'
                : mathValidation.passed
                  ? `Passed (${mathValidation.checks.length} checks)`
                  : `Mismatch (${mathValidation.failedCount} failed)`}
            </p>
            <p className="mt-0.5 text-[10.5px] text-slate-500">
              {mathValidation?.taxInclusive ? 'Tax-inclusive pricing detected' : selectedDoc.type === 'Invoice' ? 'Subtotal, tax & total checks' : 'Invoice arithmetic checks only'}
            </p>
          </div>
          <div className="bg-white px-4 py-3">
            <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Image quality</p>
            <p
              className={cn(
                'mt-1 text-[13.5px] font-bold capitalize',
                imageQualityStatus === 'poor'
                  ? 'text-red-700'
                  : imageQualityStatus === 'warning'
                    ? 'text-amber-700'
                    : imageQualityStatus === 'good'
                      ? 'text-emerald-700'
                      : 'text-slate-600',
              )}
            >
              {imageQualityStatus ? imageQualityStatus : 'N/A (non-image)'}
            </p>
            <p className="mt-0.5 text-[10.5px] text-slate-500">
              {imageQualityScore !== null && imageQualityScore !== undefined
                ? `Sharpness ${imageQualityScore.toFixed(1)}`
                : imageQualityStatus === 'skipped'
                  ? 'Check skipped'
                  : 'Digital document layer'}
            </p>
          </div>
          <div className="bg-white px-4 py-3">
            <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Flagged fields</p>
            <p className="mt-1 text-[13.5px] font-bold text-slate-900">
              {ready ? `${extraction?.flaggedCount ?? 0} of ${extraction?.fields.length ?? 0}` : '—'}
            </p>
            <p className="mt-0.5 text-[10.5px] text-slate-500">
              {ready ? `${extraction?.averageConfidence.toFixed(1) ?? '0.0'}% avg reliability` : 'Waiting for extraction'}
            </p>
          </div>
        </div>
      </Card>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-[12px] text-red-700">
          {error}
        </div>
      )}

      {imageQualityIssues.length > 0 && (
        <div className="rounded-lg border border-amber-200 bg-amber-50/80 px-4 py-3 text-[12px] text-amber-900">
          <p className="font-semibold">Image quality findings</p>
          <ul className="mt-1 space-y-0.5 text-[11.5px] text-amber-800">
            {imageQualityIssues.map((issue, idx) => (
              <li key={idx}>• {issue.message}</li>
            ))}
          </ul>
        </div>
      )}

      {loading ? (
        <Card bodyClassName="flex items-center justify-center py-12 text-[12px] text-slate-500">
          <Loader2 size={16} className="mr-2 animate-spin text-blue-600" />
          Loading final verification data…
        </Card>
      ) : !ready || !extraction ? (
        <Card>
          <EmptyState
            icon={ScanText}
            title={selectedDoc.status === 'failed' ? 'Extraction failed' : 'Verification not ready yet'}
            description={
              selectedDoc.status === 'failed'
                ? selectedDoc.errorMessage ?? 'Open the pipeline to inspect the error and retry processing.'
                : 'This document is still in progress. Check Pipeline for document progress.'
            }
            action={
              <Link
                to={`/pipeline?doc=${selectedDoc.id}`}
                className="inline-flex h-8 items-center gap-1.5 rounded border border-ink bg-ink px-3 text-[12px] font-medium text-white transition-colors hover:bg-slate-800"
              >
                Open in pipeline
              </Link>
            }
          />
        </Card>
      ) : !isVerifiedForResults ? (
        <Card>
          <EmptyState
            icon={workflowState === 'PENDING_REVIEW' || workflowState === 'VERIFICATION_FAILED' ? UserCheck : ShieldCheck}
            title={
              workflowState === 'REJECTED'
                ? 'Document was rejected'
                : workflowState === 'PENDING_REVIEW' || workflowState === 'VERIFICATION_FAILED'
                  ? 'Human Verification required before Final Results'
                  : selectedDoc.status === 'failed'
                    ? 'Document could not be verified'
                    : 'Final verification not complete yet'
            }
            description={
              workflowState === 'REJECTED'
                ? 'Rejected documents are excluded from verified final results and exports.'
                : workflowState === 'PENDING_REVIEW' || workflowState === 'VERIFICATION_FAILED'
                  ? 'Only verified information is displayed and exported here. Review and resolve the flagged fields first.'
                  : selectedDoc.status === 'failed'
                    ? selectedDoc.errorMessage ?? 'Check Document Progress to review the error and retry.'
                    : 'This document is still progressing through extraction and validation.'
            }
            action={
              workflowState === 'PENDING_REVIEW' || workflowState === 'VERIFICATION_FAILED' ? (
                <Link
                  to={`/review?doc=${selectedDoc.id}`}
                  className="inline-flex h-8 items-center gap-1.5 rounded-md bg-ink px-3.5 text-xs font-semibold text-white transition hover:bg-slate-800"
                >
                  Go to Human Verification
                </Link>
              ) : (
                <Link
                  to={`/pipeline?doc=${selectedDoc.id}`}
                  className="inline-flex h-8 items-center gap-1.5 rounded-md bg-ink px-3.5 text-xs font-semibold text-white transition hover:bg-slate-800"
                >
                  View Progress
                </Link>
              )
            }
          />
        </Card>
      ) : (
        <div className="space-y-3.5">
          {extraction.summary && (
            <Card title="Document summary" bodyClassName="p-4 text-[12.5px] leading-relaxed text-slate-700">
              {extraction.summary}
            </Card>
          )}

          {/* Original uploaded document preview (raw OCR text display removed) */}
          <Card
            title="Original uploaded document"
            subtitle={
              extraction.containsHandwriting
                ? 'Preserved handwritten source document'
                : 'Preserved source document'
            }
            actions={
              extraction.containsHandwriting ? (
                <Badge className="border-blue-200 bg-blue-50 text-blue-700">
                  Handwritten content detected
                </Badge>
              ) : undefined
            }
            bodyClassName="p-4"
          >
            {previewError ? (
              <p className="rounded border border-red-200 bg-red-50 px-3 py-2 text-[11.5px] text-red-700">
                {previewError}
              </p>
            ) : !previewUrl ? (
              <div className="flex h-48 items-center justify-center rounded border border-slate-200 bg-slate-50 text-[12px] text-slate-500">
                <Loader2 size={15} className="mr-2 animate-spin" />
                Loading preview…
              </div>
            ) : selectedDoc.mimeType?.startsWith('image/') ? (
              <div className="flex justify-center rounded border border-slate-200 bg-slate-50 p-2">
                <img
                  src={previewUrl}
                  alt={selectedDoc.name}
                  className="max-h-[380px] w-auto rounded object-contain"
                />
              </div>
            ) : selectedDoc.mimeType === 'application/pdf' || selectedDoc.extension === 'pdf' ? (
              <iframe
                src={previewUrl}
                title={selectedDoc.name}
                className="h-[380px] w-full rounded border border-slate-200 bg-white"
              />
            ) : (
              <p className="rounded border border-slate-200 bg-slate-50 px-3 py-4 text-center text-[12px] text-slate-500">
                Preview is unavailable for this file type.
              </p>
            )}
          </Card>

          {/* Clean, human-readable structured table (no raw JSON) */}
          <Card
            title={`Extracted ${selectedDoc.type} fields`}
            subtitle="Structured verified values retrieved directly from PostgreSQL"
            bodyClassName="overflow-x-auto p-0"
          >
            <table className="w-full min-w-[680px] border-collapse text-left text-[12.5px]">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/80 text-[10.5px] font-semibold uppercase tracking-[0.06em] text-slate-500">
                  <th className="px-4 py-2.5">Field</th>
                  <th className="px-4 py-2.5">Extracted Value</th>
                  <th className="px-4 py-2.5">Extraction Reliability</th>
                  <th className="px-4 py-2.5">Validation</th>
                  <th className="px-4 py-2.5 text-right">Edit</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {extraction.fields.map((field) => {
                  const meta = fieldValidationBadge(field.status);
                  const isEditing = editingFieldId === field.id;
                  return (
                    <tr key={field.id} className="hover:bg-slate-50/60">
                      <td className="px-4 py-2.5 align-top">
                        <p className="font-semibold text-slate-800">{field.label}</p>
                        <p className="text-[10.5px] text-slate-400">{field.group}</p>
                      </td>
                      <td className="px-4 py-2.5 align-top">
                        {isEditing ? (
                          <div className="space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <input
                                value={editValue}
                                onChange={(e) => setEditValue(e.target.value)}
                                placeholder={field.isMasked ? 'Enter new unmasked value' : undefined}
                                className="input h-8 max-w-xs flex-1 text-[12px]"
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
                            {field.isMasked && (
                              <p className="text-[10.5px] text-slate-500">
                                Masked for display. Enter a new value only if replacing the original extracted identifier.
                              </p>
                            )}
                          </div>
                        ) : (
                          <div>
                            <div className="flex flex-wrap items-center gap-1.5">
                              <p className="font-medium text-slate-900">
                                {field.value || <span className="italic text-slate-400">Not present</span>}
                              </p>
                              {field.isMasked && (
                                <Badge className="border-slate-200 bg-slate-100 text-slate-600">
                                  Masked
                                </Badge>
                              )}
                            </div>
                            {field.correctedBy && (
                              <p className="mt-0.5 text-[10.5px] text-blue-700">
                                Corrected by {field.correctedBy}
                                {field.originalValue ? ` (original: ${field.originalValue})` : ''}
                              </p>
                            )}
                            {field.note && field.status !== 'validated' && (
                              <p className="mt-0.5 text-[11px] text-amber-700">{field.note}</p>
                            )}
                            {field.suggestedValue && field.status !== 'validated' && (
                              <p className="mt-0.5 text-[11px] text-blue-700">
                                Calculated expected: <span className="font-semibold">{field.suggestedValue}</span>
                              </p>
                            )}
                          </div>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-4 py-2.5 align-top text-[12px] tabular-nums text-slate-600">
                        {field.value ? `${field.confidence.toFixed(1)}%` : '—'}
                      </td>
                      <td className="whitespace-nowrap px-4 py-2.5 align-top">
                        <Badge className={meta.className} dotClassName={meta.dot}>
                          {meta.label}
                        </Badge>
                      </td>
                      <td className="whitespace-nowrap px-4 py-2.5 text-right align-top">
                        {!isEditing && (
                          <button
                            type="button"
                            onClick={() => {
                              setEditingFieldId(field.id);
                              setEditValue(field.isMasked ? '' : field.value);
                            }}
                            className="rounded p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                            title="Correct extracted value"
                            aria-label={`Edit ${field.label}`}
                          >
                            <Edit3 size={13} />
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </Card>

          {/* Invoice Line Items table */}
          {lineItems.length > 0 && (
            <Card
              title="Invoice line items"
              subtitle={`${lineItems.length} item row${lineItems.length === 1 ? '' : 's'} extracted`}
              bodyClassName="overflow-x-auto p-0"
            >
              <table className="w-full min-w-[680px] border-collapse text-left text-[12px]">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/80 text-[10.5px] font-semibold uppercase tracking-[0.06em] text-slate-500">
                    <th className="px-4 py-2.5">Description</th>
                    <th className="px-4 py-2.5 text-right">Qty</th>
                    <th className="px-4 py-2.5 text-right">Unit Price</th>
                    <th className="px-4 py-2.5 text-right">Tax %</th>
                    <th className="px-4 py-2.5 text-right">Tax Amount</th>
                    <th className="px-4 py-2.5 text-right">Discount</th>
                    <th className="px-4 py-2.5 text-right">Item Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {lineItems.map((item, idx) => (
                    <tr key={`${item.description}-${idx}`} className="hover:bg-slate-50/60">
                      <td className="px-4 py-2.5 font-medium text-slate-800">{item.description}</td>
                      <td className="px-4 py-2.5 text-right tabular-nums text-slate-700">{formatNum(item.quantity)}</td>
                      <td className="px-4 py-2.5 text-right tabular-nums text-slate-700">{formatNum(item.unitPrice)}</td>
                      <td className="px-4 py-2.5 text-right tabular-nums text-slate-700">
                        {item.taxPercent !== null && item.taxPercent !== undefined ? `${item.taxPercent}%` : '—'}
                      </td>
                      <td className="px-4 py-2.5 text-right tabular-nums text-slate-700">{formatNum(item.taxAmount)}</td>
                      <td className="px-4 py-2.5 text-right tabular-nums text-slate-700">{formatNum(item.discount)}</td>
                      <td className="px-4 py-2.5 text-right font-semibold tabular-nums text-slate-900">
                        {formatNum(item.lineTotal)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>
          )}

          {/* Invoice mathematical validation breakdown */}
          {mathValidation?.applicable && (
            <Card
              title="Invoice mathematical validation"
              subtitle={mathValidation.summary}
              actions={
                <Badge
                  className={
                    mathValidation.passed
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                      : 'border-red-200 bg-red-50 text-red-700'
                  }
                >
                  <Calculator size={11} className="mr-1" />
                  {mathValidation.passed ? 'All checks valid' : `${mathValidation.failedCount} mismatch`}
                </Badge>
              }
              bodyClassName="overflow-x-auto p-0"
            >
              <table className="w-full min-w-[680px] border-collapse text-left text-[12px]">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/80 text-[10.5px] font-semibold uppercase tracking-[0.06em] text-slate-500">
                    <th className="px-4 py-2.5">Calculation</th>
                    <th className="px-4 py-2.5">Formula</th>
                    <th className="px-4 py-2.5 text-right">Calculated</th>
                    <th className="px-4 py-2.5 text-right">Extracted</th>
                    <th className="px-4 py-2.5 text-right">Difference</th>
                    <th className="px-4 py-2.5">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {mathValidation.checks.map((check) => (
                    <tr key={check.id}>
                      <td className="px-4 py-2.5 font-medium text-slate-800">{check.label}</td>
                      <td className="px-4 py-2.5 text-slate-600">{check.formula}</td>
                      <td className="px-4 py-2.5 text-right tabular-nums text-slate-800">{formatNum(check.expected)}</td>
                      <td className="px-4 py-2.5 text-right tabular-nums text-slate-800">{formatNum(check.actual)}</td>
                      <td
                        className={cn(
                          'px-4 py-2.5 text-right tabular-nums',
                          check.passed ? 'text-emerald-700' : 'font-semibold text-red-700',
                        )}
                      >
                        {check.difference >= 0 ? `+${formatNum(check.difference)}` : formatNum(check.difference)}
                      </td>
                      <td className="px-4 py-2.5">
                        <Badge
                          className={
                            check.passed
                              ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                              : 'border-red-200 bg-red-50 text-red-700'
                          }
                        >
                          {check.passed ? 'Valid' : 'Mismatch'}
                        </Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>
          )}

          {/* Validation rule summary */}
          <Card title="Validation checks" bodyClassName="divide-y divide-slate-100 p-0">
            {validation?.results && validation.results.length > 0 ? (
              validation.results.map((row) => (
                <div key={row.id} className="flex items-start gap-2.5 px-4 py-2.5 text-[11.5px]">
                  {row.passed ? (
                    <CheckCircle2 size={14} className="mt-0.5 shrink-0 text-emerald-600" />
                  ) : row.severity === 'error' ? (
                    <XCircle size={14} className="mt-0.5 shrink-0 text-red-600" />
                  ) : (
                    <AlertTriangle size={14} className="mt-0.5 shrink-0 text-amber-600" />
                  )}
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="font-semibold capitalize text-slate-800">{row.rule.replace(/_/g, ' ')}</p>
                      {row.category === 'mandatory_error' && (
                        <Badge className="border-red-200 bg-red-50 text-red-700">Mandatory error</Badge>
                      )}
                      {row.category === 'optional_inconsistency' && (
                        <Badge className="border-amber-200 bg-amber-50 text-amber-800">Optional inconsistency</Badge>
                      )}
                      {row.category === 'informational_warning' && (
                        <Badge className="border-slate-200 bg-slate-50 text-slate-600">Informational</Badge>
                      )}
                    </div>
                    <p className="text-slate-600">{row.message}</p>
                  </div>
                </div>
              ))
            ) : (
              <p className="px-4 py-5 text-center text-[11.5px] text-slate-500">No validation rules recorded.</p>
            )}
          </Card>
        </div>
      )}
    </div>
  );
}
