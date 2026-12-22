import type {
  ActivityEvent,
  ComparisonCandidatesPayload,
  ComparisonResult,
  DocumentItem,
  DocumentPipelinePayload,
  DocumentType,
  ExtractionResult,
  ValidationPayload,
} from '../types';
import { apiClient } from './http';

export interface UploadResponse {
  uploaded: Array<{
    document: DocumentItem;
    jobId: string | null;
    alreadyRunning: boolean;
    duplicateOf?: string;
  }>;
  rejected: Array<{
    name: string;
    reason: string;
    code?: string;
    duplicate?: boolean;
    existingDocumentId?: string;
    existingDocumentName?: string;
  }>;
}

// Bounded in-memory LRU Blob cache for instant repeated document previews.
// Stores Blob bytes (never shared revocable object URLs) so every consumer can safely
// revoke its own URL on unmount without invalidating another view.
const PREVIEW_CACHE_MAX_ENTRIES = 12;
const PREVIEW_CACHE_MAX_TOTAL_BYTES = 50 * 1024 * 1024;
const PREVIEW_CACHE_MAX_SINGLE_BYTES = 20 * 1024 * 1024;

const previewBlobCache = new Map<string, Blob>();
const inFlightPreviewRequests = new Map<string, Promise<Blob>>();
let previewCacheBytes = 0;

function cachePreviewBlob(id: string, blob: Blob) {
  if (blob.size === 0 || blob.size > PREVIEW_CACHE_MAX_SINGLE_BYTES) return;
  const existing = previewBlobCache.get(id);
  if (existing) {
    previewCacheBytes -= existing.size;
    previewBlobCache.delete(id);
  }
  while (
    previewBlobCache.size > 0 &&
    (previewBlobCache.size >= PREVIEW_CACHE_MAX_ENTRIES ||
      previewCacheBytes + blob.size > PREVIEW_CACHE_MAX_TOTAL_BYTES)
  ) {
    const oldestKey = previewBlobCache.keys().next().value;
    if (oldestKey === undefined) break;
    const oldestBlob = previewBlobCache.get(oldestKey);
    previewCacheBytes -= oldestBlob?.size ?? 0;
    previewBlobCache.delete(oldestKey);
  }
  previewBlobCache.set(id, blob);
  previewCacheBytes += blob.size;
}

function getCachedPreviewBlob(id: string): Blob | null {
  const blob = previewBlobCache.get(id);
  if (!blob) return null;
  // Refresh LRU order.
  previewBlobCache.delete(id);
  previewBlobCache.set(id, blob);
  return blob;
}

export const documentsService = {
  listAll(): Promise<DocumentItem[]> {
    return apiClient.get<DocumentItem[]>('/documents/all');
  },

  get(id: string): Promise<DocumentItem> {
    return apiClient.get<DocumentItem>(`/documents/${id}`);
  },

  upload(files: File[]): Promise<UploadResponse> {
    const formData = new FormData();
    files.forEach((file) => formData.append('files', file));
    return apiClient.post<UploadResponse>('/documents/upload', formData);
  },

  delete(id: string): Promise<{ id: string; name?: string; deleted: boolean; fileWarnings?: string[] }> {
    documentsService.invalidatePreviewCache(id);
    return apiClient.delete(`/documents/${id}`);
  },

  updateCategory(
    id: string,
    payload: { documentType: DocumentType; reason?: string; reprocess?: boolean },
  ): Promise<{ document: DocumentItem; previousType: string; jobId: string | null }> {
    return apiClient.patch(`/documents/${id}/category`, payload);
  },

  download(id: string, filename: string): Promise<void> {
    return apiClient.download(`/documents/${id}/download`, filename);
  },

  exportDocument(id: string, format: 'csv' | 'xlsx', fallbackFilename: string): Promise<void> {
    return apiClient.download(`/documents/${id}/export?format=${format}`, fallbackFilename);
  },

  async exportDocumentsBulk(ids: string[], format: 'csv' | 'xlsx', fallbackFilename: string): Promise<void> {
    const token = window.localStorage.getItem('eternals-auth-token');
    const response = await fetch(`${apiClient.baseUrl}/documents/export`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({ ids, format }),
    });
    if (!response.ok) {
      let message = `Export failed (${response.status})`;
      try {
        const json = await response.json();
        if (json?.error?.message) message = json.error.message;
      } catch {
        // Keep default message.
      }
      throw new Error(message);
    }
    const blob = await response.blob();
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = fallbackFilename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  },

  async fetchPreviewBlob(
    id: string,
    options?: { forceRefresh?: boolean; signal?: AbortSignal },
  ): Promise<Blob> {
    if (!options?.forceRefresh) {
      const cached = getCachedPreviewBlob(id);
      if (cached) return cached;
      const inflight = inFlightPreviewRequests.get(id);
      if (inflight) return inflight;
    }

    const request = apiClient
      .fetchBlob(`/documents/${id}/preview`, { timeoutMs: 30_000 })
      .then((blob) => {
        cachePreviewBlob(id, blob);
        return blob;
      })
      .finally(() => {
        if (inFlightPreviewRequests.get(id) === request) {
          inFlightPreviewRequests.delete(id);
        }
      });

    inFlightPreviewRequests.set(id, request);
    return request;
  },

  async fetchPreviewUrl(
    id: string,
    options?: { forceRefresh?: boolean; signal?: AbortSignal },
  ): Promise<string> {
    const blob = await documentsService.fetchPreviewBlob(id, options);
    return URL.createObjectURL(blob);
  },

  invalidatePreviewCache(id: string): void {
    const existing = previewBlobCache.get(id);
    if (existing) {
      previewCacheBytes -= existing.size;
      previewBlobCache.delete(id);
    }
    inFlightPreviewRequests.delete(id);
  },

  clearPreviewCache(): void {
    previewBlobCache.clear();
    inFlightPreviewRequests.clear();
    previewCacheBytes = 0;
  },

  getPipeline(id: string): Promise<DocumentPipelinePayload> {
    return apiClient.get<DocumentPipelinePayload>(`/documents/${id}/pipeline`);
  },

  triggerExtraction(id: string): Promise<{ job: { id: string; status: string }; alreadyRunning: boolean }> {
    return apiClient.post(`/documents/${id}/extract`);
  },

  retryJob(jobId: string): Promise<{ job: { id: string; status: string } }> {
    return apiClient.post(`/pipeline/jobs/${jobId}/retry`);
  },

  getExtraction(id: string): Promise<ExtractionResult> {
    return apiClient.get<ExtractionResult>(`/documents/${id}/extraction`);
  },

  patchField(
    id: string,
    fieldId: string,
    value: string | null,
  ): Promise<{ extraction: ExtractionResult; documentStatus: string; verification: string }> {
    return apiClient.patch(`/documents/${id}/extraction/fields`, { fieldId, value });
  },

  getValidation(id: string): Promise<ValidationPayload> {
    return apiClient.get<ValidationPayload>(`/documents/${id}/validation`);
  },

  runValidation(id: string): Promise<{ extraction: ExtractionResult; documentStatus: string }> {
    return apiClient.post(`/documents/${id}/validate`);
  },

  listActivities(limit = 30, options?: { activeOnly?: boolean }): Promise<ActivityEvent[]> {
    const query = new URLSearchParams({ limit: String(limit) });
    if (options?.activeOnly) query.set('activeOnly', 'true');
    return apiClient.get<ActivityEvent[]>(`/activities?${query.toString()}`);
  },

  markActivityRead(id: string): Promise<ActivityEvent> {
    return apiClient.patch<ActivityEvent>(`/activities/${encodeURIComponent(id)}/read`, {});
  },

  dismissActivity(id: string): Promise<ActivityEvent> {
    return apiClient.patch<ActivityEvent>(`/activities/${encodeURIComponent(id)}/dismiss`, {});
  },

  dismissAllActivities(): Promise<{ count: number; dismissedAt: string }> {
    return apiClient.post<{ count: number; dismissedAt: string }>('/activities/dismiss-all');
  },

  getComparisonCandidates(): Promise<ComparisonCandidatesPayload> {
    return apiClient.get<ComparisonCandidatesPayload>('/validation/candidates');
  },

  compare(ids: string[]): Promise<ComparisonResult> {
    return apiClient.get<ComparisonResult>(`/validation/compare?ids=${encodeURIComponent(ids.join(','))}`);
  },
};
