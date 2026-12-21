import type { DocumentItem } from '../types';
import { buildVerificationSummary } from '../data/analytics';
import { buildInitialDocuments } from '../data/documents';
import { apiClient, mockDelay } from './http';

export const analyticsService = {
  async summary(): Promise<ReturnType<typeof buildVerificationSummary>> {
    if (apiClient.isRemote) {
      return apiClient.get<ReturnType<typeof buildVerificationSummary>>('/analytics/summary');
    }
    await mockDelay();
    return buildVerificationSummary(buildInitialDocuments());
  },

  summarizeLocally(docs: DocumentItem[]): ReturnType<typeof buildVerificationSummary> {
    return buildVerificationSummary(docs);
  },
};
