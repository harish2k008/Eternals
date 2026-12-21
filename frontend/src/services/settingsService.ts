import type { AiStatusPayload, AppSettings } from '../types';
import { apiClient } from './http';

export const settingsService = {
  get(): Promise<AppSettings> {
    return apiClient.get<AppSettings>('/settings');
  },

  update(patch: Partial<AppSettings>): Promise<AppSettings> {
    return apiClient.patch<AppSettings>('/settings', patch);
  },

  getAiStatus(): Promise<AiStatusPayload> {
    return apiClient.get<AiStatusPayload>('/settings/ai-status');
  },
};
