import type { AnalyticsFilterParams, AnalyticsOverview, AnalyticsTrends } from '../types';
import { apiClient } from './http';

function toQueryString(filters?: AnalyticsFilterParams): string {
  if (!filters) return '';
  const params = new URLSearchParams();
  if (filters.range) params.set('range', filters.range);
  if (filters.from) params.set('from', filters.from);
  if (filters.to) params.set('to', filters.to);
  if (filters.type) params.set('type', filters.type);
  if (filters.status && filters.status !== 'all') params.set('status', filters.status);
  const qs = params.toString();
  return qs ? `?${qs}` : '';
}

export const analyticsService = {
  getOverview(filters?: AnalyticsFilterParams): Promise<AnalyticsOverview> {
    return apiClient.get<AnalyticsOverview>(`/analytics/overview${toQueryString(filters)}`);
  },

  getTrends(filters?: AnalyticsFilterParams): Promise<AnalyticsTrends> {
    return apiClient.get<AnalyticsTrends>(`/analytics/trends${toQueryString(filters)}`);
  },
};
