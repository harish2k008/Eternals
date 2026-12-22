import { useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Files,
  HardDrive,
  Loader2,
  ShieldCheck,
  UploadCloud,
  X,
} from 'lucide-react';
import { useApp } from '../hooks/useApp';
import { documentsService } from '../services/documentsService';
import { ApiError } from '../services/http';
import { Button } from '../components/common/Button';
import { EmptyState } from '../components/common/EmptyState';
import { DocumentTypeIcon } from '../components/common/DocumentTypeIcon';
import {
  ACCEPTED_UPLOAD_EXTENSIONS,
  ACCEPTED_UPLOAD_MIME_TYPES,
  MAX_UPLOAD_SIZE_MB,
  UploadDropzone,
} from '../components/documents/UploadDropzone';
import { cn } from '../utils/cn';
import { formatBytes } from '../utils/format';

type QueueStatus = 'queued' | 'uploading' | 'done' | 'duplicate' | 'failed';

interface QueueItem {
  id: string;
  file: File;
  name: string;
  size: number;
  extension: string;
  status: QueueStatus;
  documentId?: string;
  existingDocumentId?: string;
  existingDocumentName?: string;
  duplicateOf?: string;
  error?: string;
}

interface Rejection {
  id: string;
  name: string;
  reason: string;
}

function queueId(prefix: string, index: number) {
  return `${prefix}-${Date.now()}-${index}-${Math.random().toString(36).slice(2, 6)}`;
}

export default function UploadPage() {
  const { refreshDocuments, refreshActivities, toast } = useApp();
  const [queue, setQueue] = useState<QueueItem[]>([]);
  const [rejections, setRejections] = useState<Rejection[]>([]);
  const [uploading, setUploading] = useState(false);
  const uploadingRef = useRef(false);

  const queuedCount = queue.filter((item) => item.status === 'queued').length;
  const doneCount = queue.filter((item) => item.status === 'done').length;
  const totalSize = useMemo(() => queue.reduce((sum, item) => sum + item.size, 0), [queue]);

  const addFiles = (files: File[]) => {
    const nextRejections: Rejection[] = [];
    const nextItems: QueueItem[] = [];
    const existing = [...queue];

    files.forEach((file, index) => {
      const extension = file.name.split('.').pop()?.toLowerCase() ?? '';
      const hasAllowedExtension = ACCEPTED_UPLOAD_EXTENSIONS.includes(extension);
      const hasAllowedMime = ACCEPTED_UPLOAD_MIME_TYPES.includes(file.type);
      const rejectionId = queueId('reject', index);

      if (!hasAllowedExtension && !hasAllowedMime) {
        nextRejections.push({
          id: rejectionId,
          name: file.name,
          reason: 'Unsupported format. Use PDF, DOCX, JPG, JPEG or PNG.',
        });
        return;
      }
      if (file.size === 0) {
        nextRejections.push({ id: rejectionId, name: file.name, reason: 'The file is empty.' });
        return;
      }
      if (file.size > MAX_UPLOAD_SIZE_MB * 1024 * 1024) {
        nextRejections.push({
          id: rejectionId,
          name: file.name,
          reason: `File is larger than ${MAX_UPLOAD_SIZE_MB} MB (${formatBytes(file.size)}).`,
        });
        return;
      }
      const duplicate =
        existing.some((item) => item.name === file.name && item.size === file.size && item.status !== 'failed') ||
        nextItems.some((item) => item.name === file.name && item.size === file.size);
      if (duplicate) {
        nextRejections.push({
          id: rejectionId,
          name: file.name,
          reason: 'This file is already in the upload queue.',
        });
        return;
      }

      nextItems.push({
        id: queueId('queue', index),
        file,
        name: file.name,
        size: file.size,
        extension: (extension || 'file').toUpperCase(),
        status: 'queued',
      });
    });

    if (nextItems.length > 0) {
      setQueue((prev) => [...prev, ...nextItems]);
    }
    setRejections(nextRejections);
  };

  const startUpload = async () => {
    const pending = queue.filter((item) => item.status === 'queued');
    if (pending.length === 0 || uploading || uploadingRef.current) return;

    uploadingRef.current = true;
    setUploading(true);
    const pendingIds = new Set(pending.map((item) => item.id));
    setQueue((prev) =>
      prev.map((item) => (pendingIds.has(item.id) ? { ...item, status: 'uploading', error: undefined } : item)),
    );

    let successCount = 0;
    let duplicateCount = 0;
    const serverRejections: Rejection[] = [];

    try {
      for (const item of pending) {
        try {
          const res = await documentsService.upload([item.file]);
          const outcome = res.uploaded[0];
          if (outcome) {
            successCount += 1;
            setQueue((prev) =>
              prev.map((row) =>
                row.id === item.id
                  ? {
                      ...row,
                      status: 'done',
                      documentId: outcome.document.id,
                      duplicateOf: outcome.duplicateOf,
                    }
                  : row,
              ),
            );
          } else {
            const rejectedItem = res.rejected[0];
            const isDup = rejectedItem?.code === 'DUPLICATE_IMAGE' || rejectedItem?.duplicate;
            const reason = rejectedItem?.reason ?? 'Upload rejected by server.';
            if (isDup) duplicateCount += 1;
            serverRejections.push({ id: queueId('srv-rej', 0), name: item.name, reason });
            setQueue((prev) =>
              prev.map((row) =>
                row.id === item.id
                  ? {
                      ...row,
                      status: isDup ? 'duplicate' : 'failed',
                      existingDocumentId: rejectedItem?.existingDocumentId,
                      existingDocumentName: rejectedItem?.existingDocumentName,
                      error: reason,
                    }
                  : row,
              ),
            );
          }
        } catch (err) {
          const isDup = err instanceof ApiError && err.code === 'DUPLICATE_IMAGE';
          const details =
            isDup && err.details && typeof err.details === 'object'
              ? (err.details as { existingDocumentId?: string; existingDocumentName?: string })
              : undefined;
          const reason = err instanceof Error ? err.message : 'Upload failed.';
          if (isDup) duplicateCount += 1;
          serverRejections.push({ id: queueId('srv-err', 0), name: item.name, reason });
          setQueue((prev) =>
            prev.map((row) =>
              row.id === item.id
                ? {
                    ...row,
                    status: isDup ? 'duplicate' : 'failed',
                    existingDocumentId: details?.existingDocumentId,
                    existingDocumentName: details?.existingDocumentName,
                    error: reason,
                  }
                : row,
            ),
          );
        }
      }

      if (serverRejections.length > 0) {
        setRejections((prev) => [...prev, ...serverRejections]);
      }

      await Promise.all([
        refreshDocuments().catch(() => undefined),
        refreshActivities().catch(() => undefined),
      ]);

      if (successCount > 0 && duplicateCount > 0) {
        toast(
          `${successCount} uploaded; ${duplicateCount} duplicate image${duplicateCount === 1 ? '' : 's'} skipped.`,
          'warning',
        );
      } else if (successCount > 0) {
        toast(
          `${successCount} document${successCount === 1 ? '' : 's'} uploaded and queued for information extraction.`,
          'success',
        );
      } else if (duplicateCount > 0) {
        toast(serverRejections[0]?.reason ?? 'Duplicate image detected. This image has already been uploaded.', 'warning');
      } else if (serverRejections.length > 0) {
        toast(serverRejections[0].reason, 'error');
      }
    } finally {
      uploadingRef.current = false;
      setUploading(false);
    }
  };

  const removeItem = (id: string) => {
    setQueue((prev) => prev.filter((item) => item.id !== id || item.status === 'uploading'));
  };

  const lastUploadedId = [...queue].reverse().find((item) => item.documentId)?.documentId;

  return (
    <div className="min-w-0">
      <header className="border-b border-zinc-200 px-5 pb-5 pt-6 sm:px-7">
        <h2 className="page-heading">Upload documents</h2>
        <p className="mt-1 text-[12.5px] text-zinc-500">
          Add PDF or image files for automated classification, extraction, duplicate detection, and verification.
        </p>
      </header>

      <div className="grid grid-cols-1 xl:grid-cols-12">
        <div className="min-w-0 space-y-5 px-5 py-6 sm:px-7 xl:col-span-7">
          <UploadDropzone onFiles={addFiles} disabled={uploading} />

          {rejections.length > 0 && (
            <div className="rounded-[4px] border border-red-200 bg-red-50/70 p-3.5">
              <div className="flex items-start justify-between gap-3">
                <p className="flex items-center gap-1.5 text-[12px] font-semibold text-red-800">
                  <AlertCircle size={14} />
                  {rejections.length} file{rejections.length === 1 ? '' : 's'} could not be uploaded
                </p>
                <button
                  type="button"
                  onClick={() => setRejections([])}
                  className="rounded p-0.5 text-red-400 transition-colors hover:bg-red-100 hover:text-red-700"
                  aria-label="Dismiss validation errors"
                >
                  <X size={13} />
                </button>
              </div>
              <ul className="mt-2 space-y-1.5">
                {rejections.map((item) => (
                  <li key={item.id} className="flex flex-col gap-0.5 text-[11.5px] sm:flex-row sm:gap-1.5">
                    <span className="truncate font-semibold text-red-900">{item.name}</span>
                    <span className="text-red-700">— {item.reason}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="grid grid-cols-1 divide-y divide-zinc-200 border-y border-zinc-200 sm:grid-cols-3 sm:divide-x sm:divide-y-0">
            <div className="flex items-center gap-2.5 py-3 sm:pr-4">
              <Files size={14} className="shrink-0 text-zinc-500" />
              <div>
                <p className="text-[11.5px] font-medium text-zinc-900">PDF, DOCX, JPG, PNG</p>
                <p className="text-[10.5px] text-zinc-500">Magic-byte verified</p>
              </div>
            </div>
            <div className="flex items-center gap-2.5 py-3 sm:px-4">
              <HardDrive size={14} className="shrink-0 text-zinc-500" />
              <div>
                <p className="text-[11.5px] font-medium text-zinc-900">Up to {MAX_UPLOAD_SIZE_MB} MB</p>
                <p className="text-[10.5px] text-zinc-500">Per uploaded file</p>
              </div>
            </div>
            <div className="flex items-center gap-2.5 py-3 sm:pl-4">
              <ShieldCheck size={14} className="shrink-0 text-zinc-500" />
              <div>
                <p className="text-[11.5px] font-medium text-zinc-900">Auto-categorization</p>
                <p className="text-[10.5px] text-zinc-500">Detects document type</p>
              </div>
            </div>
          </div>
        </div>

        <aside className="min-w-0 border-t border-zinc-200 xl:col-span-5 xl:border-l xl:border-t-0">
          <header className="flex items-baseline justify-between gap-2 border-b border-zinc-200 px-5 py-4 sm:px-6">
            <div>
              <h3 className="section-heading">Upload queue</h3>
              <p className="mt-0.5 text-[11.5px] text-zinc-500">
                {queue.length > 0
                  ? `${queue.length} file${queue.length === 1 ? '' : 's'} · ${formatBytes(totalSize)} · ${doneCount} uploaded`
                  : 'No files selected yet'}
              </p>
            </div>
          </header>

          {queue.length === 0 ? (
            <EmptyState
              icon={UploadCloud}
              title="Queue is empty"
              description="Drop invoices, certificates, receipts, contracts, or other supported files to upload and process them."
            />
          ) : (
            <div className="flex flex-col">
              <ul className="max-h-[420px] divide-y divide-zinc-100 overflow-y-auto">
                {queue.map((item) => (
                  <li
                    key={item.id}
                    className={cn(
                      'px-5 py-3 sm:px-6',
                      item.status === 'done' && 'bg-emerald-50/35',
                      item.status === 'duplicate' && 'bg-amber-50/40',
                      item.status === 'failed' && 'bg-red-50/35',
                    )}
                  >
                    <div className="flex items-start gap-2.5">
                      <DocumentTypeIcon type="Other" size="sm" />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[12.5px] font-medium text-zinc-900">{item.name}</p>
                        <p className="font-mono text-[10.5px] text-zinc-500">
                          {item.extension} · {formatBytes(item.size)}
                        </p>
                        {item.duplicateOf && (
                          <p className="mt-1 flex items-center gap-1 text-[11px] text-amber-800">
                            <AlertTriangle size={11} />
                            Exact duplicate of {item.duplicateOf} (still queued for review)
                          </p>
                        )}
                        {item.status === 'duplicate' && (
                          <div className="mt-1 space-y-1">
                            <p className="flex items-center gap-1 text-[11px] font-medium text-amber-800">
                              <AlertTriangle size={11} className="shrink-0" />
                              {item.error ?? 'Duplicate image detected. This image has already been uploaded.'}
                            </p>
                            {item.existingDocumentId && (
                              <Link
                                to={`/documents?doc=${item.existingDocumentId}`}
                                className="inline-block text-[11px] font-medium text-zinc-900 underline"
                              >
                                View existing{item.existingDocumentName ? ` (${item.existingDocumentName})` : ''} →
                              </Link>
                            )}
                          </div>
                        )}
                        {item.status !== 'duplicate' && item.error && (
                          <p className="mt-1 text-[11px] text-red-700">{item.error}</p>
                        )}
                        {item.status === 'done' && item.documentId && (
                          <div className="mt-1.5 flex items-center gap-3 text-[11px] font-medium">
                            <Link to={`/pipeline?doc=${item.documentId}`} className="text-zinc-900 underline">
                              View progress →
                            </Link>
                            <Link to={`/extraction?doc=${item.documentId}`} className="text-zinc-500 hover:text-zinc-900 hover:underline">
                              Final Verification
                            </Link>
                          </div>
                        )}
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        {item.status === 'uploading' && (
                          <Loader2 size={14} className="animate-spin text-zinc-700" />
                        )}
                        {item.status === 'done' && (
                          <CheckCircle2 size={15} className="text-emerald-600" />
                        )}
                        {item.status === 'duplicate' && (
                          <AlertTriangle size={15} className="text-amber-600" />
                        )}
                        {item.status === 'failed' && (
                          <AlertCircle size={15} className="text-red-600" />
                        )}
                        {item.status !== 'uploading' && (
                          <button
                            type="button"
                            onClick={() => removeItem(item.id)}
                            className="rounded p-1 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700"
                            aria-label={`Remove ${item.name}`}
                          >
                            <X size={13} />
                          </button>
                        )}
                      </div>
                    </div>
                  </li>
                ))}
              </ul>

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-zinc-200 bg-surface px-5 py-3 sm:px-6">
                <Button
                  variant="primary"
                  size="sm"
                  onClick={startUpload}
                  disabled={queuedCount === 0 || uploading}
                  leftIcon={uploading ? <Loader2 size={13} className="animate-spin" /> : <UploadCloud size={13} />}
                >
                  {uploading
                    ? 'Uploading...'
                    : `Upload ${queuedCount} file${queuedCount === 1 ? '' : 's'}`}
                </Button>
                {lastUploadedId && (
                  <Link
                    to={`/pipeline?doc=${lastUploadedId}`}
                    className="inline-flex items-center gap-1 text-[11.5px] font-medium text-zinc-700 hover:text-zinc-950 hover:underline"
                  >
                    View progress
                    <ArrowRight size={13} />
                  </Link>
                )}
              </div>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
