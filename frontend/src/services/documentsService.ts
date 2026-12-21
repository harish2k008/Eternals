import type { DocumentItem, ProcessingStatus } from '../types';
import { buildInitialDocuments } from '../data/documents';
import { apiClient, mockDelay } from './http';

/**
 * Document API boundary. The local demo uses the synchronous snapshot and
 * simulated upload progress. Replace these calls with FastAPI endpoints such as
 * GET /documents, POST /documents and PATCH /documents/{id}/status.
 */
export const documentsService = {
  getInitialSnapshot(): DocumentItem[] {
    return buildInitialDocuments();
  },

  async list(): Promise<DocumentItem[]> {
    if (apiClient.isRemote) return apiClient.get<DocumentItem[]>('/documents');
    await mockDelay();
    return buildInitialDocuments();
  },

  async get(id: string): Promise<DocumentItem | undefined> {
    if (apiClient.isRemote) return apiClient.get<DocumentItem>(`/documents/${id}`);
    await mockDelay();
    return buildInitialDocuments().find((doc) => doc.id === id);
  },

  async updateStatus(id: string, status: ProcessingStatus): Promise<{ id: string; status: ProcessingStatus }> {
    if (apiClient.isRemote) {
      return apiClient.patch<{ id: string; status: ProcessingStatus }>(`/documents/${id}/status`, {
        status,
      });
    }
    await mockDelay(80);
    return { id, status };
  },
};
