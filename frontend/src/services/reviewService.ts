import type { ReviewCase, ReviewDecision } from '../types';
import { apiClient } from './http';

export interface FieldReviewActionResponse {
  documentId: string;
  fieldKey: string;
  originalValue?: string | null;
  value?: string | null;
  reviewStatus: string;
  fieldStatus: string;
  unresolvedCount: number;
  documentStatus: string;
  workflowState: string;
  verification: string;
  finalized: boolean;
}

export interface FinalizeReviewResponse {
  finalized: boolean;
  alreadyApproved?: boolean;
  documentId: string;
  workflowState: string;
  documentStatus: string;
  verification: string;
  approvedAt?: string | null;
  finalVerifiedAt?: string | null;
  failedFields?: Array<{ fieldKey: string; label: string; note?: string | null }>;
}

export const reviewService = {
  listQueue(): Promise<ReviewCase[]> {
    return apiClient.get<ReviewCase[]>('/reviews');
  },

  listDecisions(): Promise<{ decisions: Record<string, ReviewDecision>; recent: Array<ReviewDecision & { id: string; documentName: string }> }> {
    return apiClient.get('/reviews/decisions');
  },

  submitDecision(
    documentId: string,
    decision: 'approved' | 'rejected',
    comments: string,
  ): Promise<ReviewDecision & { documentStatus: string; workflowState?: string; verification: string; finalized?: boolean }> {
    return apiClient.post(`/documents/${documentId}/review`, { decision, comments });
  },

  approveField(documentId: string, fieldId: string, comments = ''): Promise<FieldReviewActionResponse> {
    return apiClient.post(`/documents/${documentId}/review/fields/${encodeURIComponent(fieldId)}/approve`, {
      comments,
    });
  },

  correctField(
    documentId: string,
    fieldId: string,
    value: string | null,
    reason: string,
  ): Promise<FieldReviewActionResponse> {
    return apiClient.post(`/documents/${documentId}/review/fields/${encodeURIComponent(fieldId)}/correct`, {
      value,
      reason,
    });
  },

  finalizeReview(documentId: string): Promise<FinalizeReviewResponse> {
    return apiClient.post(`/documents/${documentId}/review/finalize`);
  },

  approveImageQuality(
    documentId: string,
    comments = '',
  ): Promise<{
    documentId: string;
    imageQualityNeedsReview: boolean;
    workflowState: string;
    documentStatus: string;
    verification: string;
    finalized: boolean;
  }> {
    return apiClient.post(`/documents/${documentId}/review/image-quality/approve`, { comments });
  },
};
