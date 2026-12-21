import type { AuthUser } from '../types';
import { apiClient } from './http';

export interface AuthResponse {
  user: AuthUser;
  token: string;
}

export const authService = {
  register(input: { fullName: string; email: string; password: string }): Promise<AuthResponse> {
    return apiClient.post<AuthResponse>('/auth/register', input);
  },

  login(input: { email: string; password: string }): Promise<AuthResponse> {
    return apiClient.post<AuthResponse>('/auth/login', input);
  },

  me(): Promise<{ user: AuthUser }> {
    return apiClient.get<{ user: AuthUser }>('/auth/me');
  },

  changePassword(input: { currentPassword: string; newPassword: string }): Promise<{ changed: boolean }> {
    return apiClient.post<{ changed: boolean }>('/auth/change-password', input);
  },
};
