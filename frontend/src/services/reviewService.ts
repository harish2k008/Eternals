import type { ReviewDecision } from '../types';
import { apiClient, mockDelay } from './http';

/**
 * Human review API boundary. Replace with FastAPI review endpoints when the
 * backend is ready (for example POST /reviews/{documentId}/decision).
 */
export const reviewService = {
  createDecision(
    documentId: string,
    decision: 'approved' | 'rejected',
    comments: string,
    reviewer: string,
  ): ReviewDecision {
    return {
      documentId,
      decision,
      comments,
      reviewer,
      decidedAt: new Date().toISOString(),
    };
  },

  async submitDecision(decision: ReviewDecision): Promise<ReviewDecision> {
    if (apiClient.isRemote) {
      return apiClient.post<ReviewDecision>(`/reviews/${decision.documentId}/decision`, decision);
    }
    await mockDelay(80);
    return decision;
  },
};
