import type { AppSettings } from '../types';
import { apiClient, mockDelay } from './http';

export const settingsService = {
  async save(settings: AppSettings): Promise<AppSettings> {
    if (apiClient.isRemote) {
      return apiClient.patch<AppSettings>('/settings', settings);
    }
    await mockDelay(80);
    return settings;
  },
};
