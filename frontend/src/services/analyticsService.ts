import type { AnalyticsOverview, AnalyticsTrends } from '../types';
import { apiClient } from './http';

export const analyticsService = {
  getOverview(): Promise<AnalyticsOverview> {
    return apiClient.get<AnalyticsOverview>('/analytics/overview');
  },

  getTrends(): Promise<AnalyticsTrends> {
    return apiClient.get<AnalyticsTrends>('/analytics/trends');
  },
};
