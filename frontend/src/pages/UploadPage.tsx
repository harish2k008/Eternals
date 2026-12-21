import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Files,
  HardDrive,
  Info,
  ShieldCheck,
  UploadCloud,
  X,
} from 'lucide-react';
import type { DocumentItem, DocumentType } from '../types';
import { useApp } from '../hooks/useApp';
import { Card } from '../components/common/Card';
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

type QueueStatus = 'queued' | 'uploading' | 'done';

interface QueueItem {
  id: string;
  name: string;
  size: number;
  extension: string;
  type: DocumentType;
  progress: number;
  status: QueueStatus;
}

interface Rejection {
  id: string;
  name: string;
  reason: string;
}

function inferDocumentType(fileName: string): DocumentType {
  const lower = fileName.toLowerCase();
  if (/(^|[^a-z])(inv|invoice)/.test(lower)) return 'Invoice';
  if (/(cert|certificate)/.test(lower)) return 'Certificate';
  if (/(frm|form|application)/.test(lower)) return 'Form';
  if (/(rpt|report|statement)/.test(lower)) return 'Report';
  return 'Other';
}

function queueId(prefix: string, index: number) {
  return `${prefix}-${Date.now()}-${index}-${Math.random().toString(36).slice(2, 6)}`;
}

export default function UploadPage() {
  const { registerUploadedDocuments, toast } = useApp();
  const [queue, setQueue] = useState<QueueItem[]>([]);
  const [rejections, setRejections] = useState<Rejection[]>([]);

  const queuedCount = queue.filter((item) => item.status === 'queued').length;
  const uploadingCount = queue.filter((item) => item.status === 'uploading').length;
  const doneCount = queue.filter((item) => item.status === 'done').length;
  const hasUploading = uploadingCount > 0;
  const allDone = queue.length > 0 && queuedCount === 0 && uploadingCount === 0;
  const totalSize = useMemo(() => queue.reduce((sum, item) => sum + item.size, 0), [queue]);
  const totalProgress = useMemo(() => {
    if (queue.length === 0) return 0;
    return Math.round(queue.reduce((sum, item) => sum + item.progress, 0) / queue.length);
  }, [queue]);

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
          reason: 'Unsupported format. Use PDF, JPG, JPEG or PNG.',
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
        existing.some((item) => item.name === file.name && item.size === file.size) ||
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
        name: file.name,
        size: file.size,
        extension: (extension || 'file').toUpperCase(),
        type: inferDocumentType(file.name),
        progress: 0,
        status: 'queued',
      });
    });

    if (nextItems.length > 0) {
      setQueue((prev) => [...prev, ...nextItems]);
    }
    setRejections(nextRejections);
  };

  useEffect(() => {
    if (!hasUploading) return;
    const timer = window.setInterval(() => {
      setQueue((prev) =>
        prev.map((item) =>
          item.status === 'uploading' && item.progress < 100
            ? {
                ...item,
                progress: Math.min(
                  100,
                  item.progress + 6 + ((item.name.length * 3 + item.progress) % 10),
                ),
              }
            : item,
        ),
      );
    }, 190);
    return () => window.clearInterval(timer);
  }, [hasUploading]);

  useEffect(() => {
    const completed = queue.filter(
      (item) => item.status === 'uploading' && item.progress >= 100,
    );
    if (completed.length === 0) return;

    const completedIds = new Set(completed.map((item) => item.id));
    setQueue((prev) =>
      prev.map((item) =>
        completedIds.has(item.id) ? { ...item, status: 'done' as const, progress: 100 } : item,
      ),
    );

    const now = Date.now();
    const newDocs: DocumentItem[] = completed.map((item, index) => ({
      id: queueId('doc-upl', index),
      name: item.name,
      type: item.type,
      uploadedAt: new Date(now + index).toISOString(),
      sizeBytes: item.size,
      pages: Math.max(1, Math.min(24, Math.ceil(item.size / 480_000))),
      status: 'processing',
      verification: 'pending',
      confidence: 0,
      source: 'Web upload',
      uploadedBy: 'Deadpool',
      documentNumber: item.name.replace(/\.[^/.]+$/, ''),
    }));

    registerUploadedDocuments(newDocs);
    toast(
      `${newDocs.length} document${newDocs.length === 1 ? '' : 's'} uploaded. Open the pipeline to simulate processing.`,
      'success',
    );
  }, [queue, registerUploadedDocuments, toast]);

  const startUpload = () => {
    if (queuedCount === 0 || hasUploading) return;
    setQueue((prev) =>
      prev.map((item) =>
        item.status === 'queued' ? { ...item, status: 'uploading' as const, progress: 0 } : item,
      ),
    );
  };

  const removeItem = (id: string) => {
    setQueue((prev) => prev.filter((item) => item.id !== id || item.status === 'uploading'));
  };

  return (
    <div className="grid grid-cols-1 gap-3.5 xl:grid-cols-12">
      <div className="min-w-0 space-y-3.5 xl:col-span-7">
        <Card
          title="Add documents"
          subtitle="Select one or more files for the demo workspace"
          actions={
            <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] font-semibold text-slate-500">
              <ShieldCheck size={11} />
              Local demo
            </span>
          }
          bodyClassName="px-4 pb-4 pt-3"
        >
          <UploadDropzone onFiles={addFiles} disabled={hasUploading} />

          {rejections.length > 0 && (
            <div className="mt-3 rounded-lg border border-red-200 bg-red-50/70 p-3">
              <div className="flex items-start justify-between gap-3">
                <p className="flex items-center gap-1.5 text-[12px] font-semibold text-red-700">
                  <AlertCircle size={14} />
                  {rejections.length} file{rejections.length === 1 ? '' : 's'} could not be added
                </p>
                <button
                  type="button"
                  onClick={() => setRejections([])}
                  className="rounded p-0.5 text-red-400 transition hover:bg-red-100 hover:text-red-600"
                  aria-label="Dismiss validation errors"
                >
                  <X size={13} />
                </button>
              </div>
              <ul className="mt-2 space-y-1.5">
                {rejections.map((item) => (
                  <li key={item.id} className="flex flex-col gap-0.5 text-[11px] sm:flex-row sm:gap-1.5">
                    <span className="truncate font-semibold text-red-800">{item.name}</span>
                    <span className="text-red-600">— {item.reason}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-3">
            <div className="flex items-center gap-2.5 rounded-md border border-slate-200 bg-slate-50/70 px-2.5 py-2">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-blue-100 bg-blue-50 text-blue-600">
                <Files size={14} />
              </span>
              <div className="min-w-0">
                <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                  Formats
                </p>
                <p className="truncate text-[11.5px] font-semibold text-slate-700">
                  PDF, JPG, JPEG, PNG
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2.5 rounded-md border border-slate-200 bg-slate-50/70 px-2.5 py-2">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-emerald-100 bg-emerald-50 text-emerald-600">
                <HardDrive size={14} />
              </span>
              <div className="min-w-0">
                <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                  Max file size
                </p>
                <p className="truncate text-[11.5px] font-semibold text-slate-700">
                  {MAX_UPLOAD_SIZE_MB} MB per file
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2.5 rounded-md border border-slate-200 bg-slate-50/70 px-2.5 py-2">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-amber-100 bg-amber-50 text-amber-600">
                <UploadCloud size={14} />
              </span>
              <div className="min-w-0">
                <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                  Batch upload
                </p>
                <p className="truncate text-[11.5px] font-semibold text-slate-700">
                  Multiple files at once
                </p>
              </div>
            </div>
          </div>
        </Card>

        <div className="flex items-start gap-2.5 rounded-lg border border-blue-100 bg-blue-50/60 px-3.5 py-3">
          <Info size={15} className="mt-0.5 shrink-0 text-blue-600" />
          <div>
            <p className="text-[11.5px] font-semibold text-blue-900">This upload is a local demo</p>
            <p className="mt-0.5 text-[11px] leading-relaxed text-blue-800/80">
              Files stay in your browser and are never sent to a server. Upload progress is simulated.
              After upload, new documents enter the workspace as <strong>Processing</strong> so you can
              run the demo pipeline.
            </p>
          </div>
        </div>
      </div>

      <div className="min-w-0 xl:col-span-5">
        <Card
          className="xl:sticky xl:top-[80px]"
          title={
            <span className="flex items-center gap-2">
              Upload queue
              <span className="rounded-full border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10px] font-semibold text-slate-500">
                {queue.length}
              </span>
            </span>
          }
          subtitle={
            queue.length > 0
              ? `${formatBytes(totalSize)} selected · ${doneCount} uploaded`
              : 'Selected documents and upload progress'
          }
          bodyClassName="min-h-[230px]"
          footer={
            <div className="flex w-full flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <p className="text-[11.5px] font-semibold text-slate-700">
                  {uploadingCount > 0
                    ? `Uploading ${uploadingCount} file${uploadingCount === 1 ? '' : 's'} · ${totalProgress}%`
                    : queuedCount > 0
                      ? `${queuedCount} file${queuedCount === 1 ? '' : 's'} ready · ${formatBytes(totalSize)}`
                      : allDone
                        ? 'All files uploaded'
                        : 'No files queued'}
                </p>
                <p className="mt-0.5 text-[10.5px] text-slate-500">
                  {hasUploading ? 'Files stay in this browser.' : 'Accepted files are added to local demo state.'}
                </p>
              </div>
              <Button
                variant="primary"
                size="md"
                onClick={startUpload}
                disabled={queuedCount === 0 || hasUploading}
                loading={hasUploading}
                leftIcon={!hasUploading ? <UploadCloud size={15} /> : undefined}
                className="w-full sm:w-auto"
              >
                {hasUploading
                  ? 'Uploading...'
                  : queuedCount > 0
                    ? `Upload ${queuedCount} file${queuedCount === 1 ? '' : 's'}`
                    : allDone
                      ? 'Upload complete'
                      : 'Upload files'}
              </Button>
            </div>
          }
        >
          {queue.length === 0 ? (
            <EmptyState
              icon={UploadCloud}
              title="No files selected yet"
              description="Drop files into the upload area or browse your computer. Accepted files appear here with validation and progress."
              className="py-8"
            />
          ) : (
            <>
              {allDone && (
                <div className="mb-3 flex flex-col gap-2 rounded-lg border border-emerald-200 bg-emerald-50/70 p-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex items-start gap-2">
                    <CheckCircle2 size={15} className="mt-0.5 shrink-0 text-emerald-600" />
                    <div>
                      <p className="text-[11.5px] font-semibold text-emerald-800">
                        Upload complete
                      </p>
                      <p className="mt-0.5 text-[10.5px] leading-snug text-emerald-700">
                        {doneCount} document{doneCount === 1 ? '' : 's'} added with status Processing.
                      </p>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <Link
                      to="/documents"
                      className="inline-flex h-7 items-center rounded-md border border-emerald-200 bg-white px-2.5 text-[11px] font-semibold text-emerald-700 transition hover:bg-emerald-50"
                    >
                      Documents
                    </Link>
                    <Link
                      to="/pipeline"
                      className="inline-flex h-7 items-center gap-1 rounded-md bg-ink px-2.5 text-[11px] font-semibold text-white transition hover:bg-slate-800"
                    >
                      Pipeline
                      <ArrowRight size={12} />
                    </Link>
                  </div>
                </div>
              )}
              <ul className="divide-y divide-slate-100">
                {queue.map((item) => (
                  <li key={item.id} className="flex gap-2.5 py-3 first:pt-0.5 last:pb-1">
                    <DocumentTypeIcon type={item.type} size="md" />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="truncate text-[12px] font-semibold text-slate-800" title={item.name}>
                            {item.name}
                          </p>
                          <p className="mt-0.5 text-[10.5px] text-slate-500">
                            {item.type} · {formatBytes(item.size)} · {item.extension}
                          </p>
                        </div>
                        <div className="flex shrink-0 items-center gap-1.5">
                          {item.status === 'uploading' && (
                            <span className="text-[10.5px] font-semibold tabular-nums text-blue-600">
                              {Math.round(item.progress)}%
                            </span>
                          )}
                          {item.status === 'done' && (
                            <CheckCircle2 size={15} className="text-emerald-600" />
                          )}
                          {item.status !== 'uploading' && (
                            <button
                              type="button"
                              onClick={() => removeItem(item.id)}
                              className="rounded p-1 text-slate-400 transition hover:bg-slate-100 hover:text-slate-600"
                              aria-label={`Remove ${item.name} from the queue`}
                              title="Remove from list"
                            >
                              <X size={13} />
                            </button>
                          )}
                        </div>
                      </div>

                      {item.status === 'queued' && (
                        <p className="mt-1.5 text-[10.5px] font-medium text-slate-400">
                          Ready to upload
                        </p>
                      )}
                      {item.status === 'uploading' && (
                        <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-100">
                          <div
                            className={cn('h-full rounded-full bg-blue-600 transition-[width] duration-200')}
                            style={{ width: `${item.progress}%` }}
                          />
                        </div>
                      )}
                      {item.status === 'done' && (
                        <p className="mt-1.5 text-[10.5px] font-medium text-emerald-700">
                          Uploaded · queued for processing
                        </p>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            </>
          )}
        </Card>
      </div>
    </div>
  );
}
