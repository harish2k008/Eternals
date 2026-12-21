import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  Check,
  Download,
  Eye,
  FileText,
  GitCompare,
  Loader2,
  ScanText,
  ShieldCheck,
  Trash2,
  Workflow,
} from 'lucide-react';
import { DOCUMENT_TYPES, type DocumentItem, type DocumentType, type ExtractionResult } from '../../types';
import { useApp } from '../../hooks/useApp';
import { documentsService } from '../../services/documentsService';
import {
  formatBytes,
  formatDateTime,
  formatPercent,
} from '../../utils/format';
import { cn } from '../../utils/cn';
import { Modal } from '../common/Modal';
import { Button } from '../common/Button';
import { StatusBadge, VerificationBadge } from '../common/Badge';
import { DocumentTypeIcon } from '../common/DocumentTypeIcon';

type ModalView = 'preview' | 'details';

interface DocumentPreviewModalProps {
  document: DocumentItem | null;
  initialView?: ModalView;
  onClose: () => void;
  onRequestDelete?: (doc: DocumentItem) => void;
}

const linkButtonClass =
  'inline-flex h-8 items-center justify-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 shadow-[0_1px_2px_rgba(15,23,42,0.03)] transition hover:border-slate-300 hover:bg-slate-50';

export function DocumentPreviewModal({
  document,
  initialView = 'preview',
  onClose,
  onRequestDelete,
}: DocumentPreviewModalProps) {
  const { updateDocumentCategory, toast } = useApp();
  const [view, setView] = useState<ModalView>(initialView);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [extraction, setExtraction] = useState<ExtractionResult | null>(null);
  const [selectedType, setSelectedType] = useState<DocumentType>('Other');
  const [reprocessOnSave, setReprocessOnSave] = useState(true);
  const [savingCategory, setSavingCategory] = useState(false);

  useEffect(() => {
    setView(initialView);
  }, [initialView, document?.id]);

  useEffect(() => {
    if (document) setSelectedType(document.type);
  }, [document?.id, document?.type]);

  useEffect(() => {
    if (!document) return;
    let active = true;
    let objectUrl: string | null = null;
    setPreviewUrl(null);
    setPreviewError(null);

    documentsService
      .fetchPreviewUrl(document.id)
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
        setPreviewError(err instanceof Error ? err.message : 'Unable to load file preview.');
      });

    documentsService
      .getExtraction(document.id)
      .then((res) => {
        if (active) setExtraction(res);
      })
      .catch(() => {
        if (active) setExtraction(null);
      });

    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [document?.id]);

  if (!document) return null;

  const isPdf = document.mimeType === 'application/pdf' || document.extension === 'pdf';
  const isImage = Boolean(document.mimeType?.startsWith('image/'));
  const categoryChanged = selectedType !== document.type;

  const handleDownload = async () => {
    try {
      await documentsService.download(document.id, document.name);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Download failed.', 'error');
    }
  };

  const handleSaveCategory = async () => {
    if (!categoryChanged && !document.classificationNeedsReview) return;
    setSavingCategory(true);
    try {
      await updateDocumentCategory(
        document.id,
        selectedType,
        document.classificationNeedsReview && !categoryChanged
          ? `Category confirmed as ${selectedType}.`
          : `Category corrected from ${document.type} to ${selectedType}.`,
        reprocessOnSave && categoryChanged,
      );
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to update document category.', 'error');
    } finally {
      setSavingCategory(false);
    }
  };

  const metaRows = [
    ['Document ID', document.id],
    ['Category', document.type],
    ['Uploaded', formatDateTime(document.uploadedAt)],
    ['File size', formatBytes(document.sizeBytes)],
    ['Pages', `${document.pages}`],
    ['Intake channel', document.source],
    ['Uploaded by', document.uploadedBy],
    ['Vendor / Issuer', document.vendor ?? 'Not identified'],
    ['Document number', document.documentNumber ?? 'Not identified'],
    ['Extraction confidence', document.status === 'processing' ? 'Pending' : formatPercent(document.confidence)],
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
              {document.type} · {formatBytes(document.sizeBytes)} · {document.pages}{' '}
              {document.pages === 1 ? 'page' : 'pages'}
            </span>
          </span>
        </span>
      }
      subtitle={
        <span className="mt-2 flex flex-wrap items-center gap-1.5">
          <StatusBadge status={document.status} />
          <VerificationBadge status={document.verification} />
          {document.classificationSource && (
            <span className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10.5px] font-medium text-slate-600">
              Classified via {document.classificationSource}
              {document.classificationConfidence !== null && document.classificationConfidence !== undefined
                ? ` (${document.classificationConfidence.toFixed(0)}%)`
                : ''}
            </span>
          )}
          {document.classificationNeedsReview && (
            <span className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10.5px] font-semibold text-amber-700">
              <AlertTriangle size={11} />
              Confirm category
            </span>
          )}
        </span>
      }
      bodyClassName="px-4 py-4 sm:px-5"
    >
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex rounded-md border border-slate-200 bg-slate-50 p-0.5">
          {(
            [
              { id: 'preview' as const, label: 'Source preview', icon: Eye },
              { id: 'details' as const, label: 'Details & category', icon: FileText },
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
                  view === tab.id ? 'bg-ink text-white shadow-sm' : 'text-slate-500 hover:text-slate-800',
                )}
              >
                <Icon size={13} />
                {tab.label}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={handleDownload} leftIcon={<Download size={13} />}>
            Download
          </Button>
          {onRequestDelete && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => onRequestDelete(document)}
              leftIcon={<Trash2 size={13} />}
              className="border-red-200 text-red-600 hover:border-red-300 hover:bg-red-50"
            >
              Delete
            </Button>
          )}
        </div>
      </div>

      {document.errorMessage && document.status === 'failed' && (
        <div className="mb-4 flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-[12px] text-red-700">
          <AlertTriangle size={15} className="mt-0.5 shrink-0" />
          <div>
            <p className="font-semibold">Processing failed</p>
            <p className="mt-0.5">{document.errorMessage}</p>
          </div>
        </div>
      )}

      {view === 'preview' ? (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          <div className="flex min-h-[380px] flex-col items-center justify-center overflow-hidden rounded-lg border border-slate-200 bg-slate-100/80 p-2 lg:col-span-7">
            {previewError ? (
              <p className="px-4 text-center text-[12px] text-red-600">{previewError}</p>
            ) : !previewUrl ? (
              <div className="flex items-center gap-2 text-[12px] text-slate-500">
                <Loader2 size={15} className="animate-spin" />
                Loading real source file…
              </div>
            ) : isPdf ? (
              <iframe
                src={previewUrl}
                title={document.name}
                className="h-[440px] w-full rounded border border-slate-200 bg-white"
              />
            ) : isImage ? (
              <img
                src={previewUrl}
                alt={document.name}
                className="max-h-[440px] w-auto rounded object-contain shadow-sm"
              />
            ) : (
              <div className="space-y-2 p-6 text-center">
                <FileText size={28} className="mx-auto text-slate-400" />
                <p className="text-[12.5px] font-medium text-slate-700">
                  Browser preview is not available for .{document.extension} files.
                </p>
                <Button variant="outline" size="sm" onClick={handleDownload} leftIcon={<Download size={13} />}>
                  Download original file
                </Button>
              </div>
            )}
          </div>

          <div className="space-y-4 lg:col-span-5">
            <div>
              <h3 className="section-title">Document information</h3>
              <dl className="mt-2 divide-y divide-slate-100 overflow-hidden rounded-lg border border-slate-200">
                {metaRows.slice(0, 7).map(([label, value]) => (
                  <div key={label} className="flex items-start justify-between gap-3 px-3 py-2">
                    <dt className="text-[11px] text-slate-500">{label}</dt>
                    <dd className="max-w-[62%] truncate text-right text-[11.5px] font-medium text-slate-800" title={value}>
                      {value}
                    </dd>
                  </div>
                ))}
              </dl>
            </div>

            <div>
              <h3 className="section-title">Continue with this document</h3>
              <div className="mt-2 grid grid-cols-2 gap-2">
                <Link to={`/extraction?doc=${document.id}`} onClick={onClose} className={linkButtonClass}>
                  <ScanText size={13} />
                  Extraction
                </Link>
                <Link to={`/pipeline?doc=${document.id}`} onClick={onClose} className={linkButtonClass}>
                  <Workflow size={13} />
                  Pipeline
                </Link>
                <Link to="/validation" onClick={onClose} className={linkButtonClass}>
                  <GitCompare size={13} />
                  Compare
                </Link>
                <Link
                  to={`/review?doc=${document.id}`}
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
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          <div className="space-y-4 lg:col-span-6">
            <div>
              <h3 className="section-title">Metadata</h3>
              <dl className="mt-2 divide-y divide-slate-100 overflow-hidden rounded-lg border border-slate-200">
                {metaRows.map(([label, value]) => (
                  <div key={label} className="flex items-start justify-between gap-3 px-3 py-2">
                    <dt className="text-[11px] text-slate-500">{label}</dt>
                    <dd className="max-w-[65%] break-all text-right text-[11.5px] font-medium text-slate-800">
                      {value}
                    </dd>
                  </div>
                ))}
              </dl>
            </div>
          </div>

          <div className="space-y-4 lg:col-span-6">
            <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5">
              <h3 className="section-title">Document classification</h3>
              <p className="mt-1.5 text-[11.5px] leading-relaxed text-slate-600">
                {document.classificationReason ?? 'Classification details will appear once processing finishes.'}
              </p>

              <div className="mt-3 space-y-2.5">
                <label className="block">
                  <span className="text-[11px] font-semibold text-slate-700">Correct category</span>
                  <select
                    value={selectedType}
                    onChange={(e) => setSelectedType(e.target.value as DocumentType)}
                    className="select mt-1 w-full"
                  >
                    {DOCUMENT_TYPES.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                </label>

                {categoryChanged && (
                  <label className="flex items-center gap-2 text-[11.5px] text-slate-600">
                    <input
                      type="checkbox"
                      checked={reprocessOnSave}
                      onChange={(e) => setReprocessOnSave(e.target.checked)}
                      className="h-3.5 w-3.5 rounded border-slate-300 text-blue-600"
                    />
                    Re-run extraction with the {selectedType} schema
                  </label>
                )}

                <Button
                  variant="primary"
                  size="sm"
                  onClick={handleSaveCategory}
                  disabled={savingCategory || (!categoryChanged && !document.classificationNeedsReview)}
                  leftIcon={savingCategory ? <Loader2 size={13} className="animate-spin" /> : <Check size={13} />}
                >
                  {categoryChanged ? 'Save category' : 'Confirm category'}
                </Button>
              </div>
            </div>

            {extraction && extraction.ready && (
              <div className="rounded-lg border border-slate-200 bg-white p-3.5">
                <h3 className="section-title">Extraction snapshot</h3>
                <p className="mt-1 text-[11.5px] text-slate-600">
                  {extraction.fields.length} schema fields · {formatPercent(extraction.averageConfidence)} average confidence ·{' '}
                  {extraction.flaggedCount} flagged.
                </p>
                {extraction.summary && (
                  <p className="mt-2 rounded bg-slate-50 p-2 text-[11.5px] text-slate-600">
                    {extraction.summary}
                  </p>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </Modal>
  );
}
