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
  rejected: Array<{ name: string; reason: string }>;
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

  fetchPreviewUrl(id: string): Promise<string> {
    return apiClient.fetchBlobUrl(`/documents/${id}/download`);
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

  listActivities(limit = 30): Promise<ActivityEvent[]> {
    return apiClient.get<ActivityEvent[]>(`/activities?limit=${limit}`);
  },

  getComparisonCandidates(): Promise<ComparisonCandidatesPayload> {
    return apiClient.get<ComparisonCandidatesPayload>('/validation/candidates');
  },

  compare(ids: string[]): Promise<ComparisonResult> {
    return apiClient.get<ComparisonResult>(`/validation/compare?ids=${encodeURIComponent(ids.join(','))}`);
  },
};
