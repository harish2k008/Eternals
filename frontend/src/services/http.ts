/**
 * Shared HTTP client for the future FastAPI backend.
 * When VITE_API_BASE_URL is empty, the services fall back to local demo data.
 */
const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/$/, '');

export class ApiError extends Error {
  status: number;
  payload: unknown;

  constructor(message: string, status: number, payload?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.payload = payload;
  }
}

export const apiClient = {
  isRemote: API_BASE_URL.length > 0,
  baseUrl: API_BASE_URL,

  async request<T>(path: string, init: RequestInit = {}): Promise<T> {
    if (!this.isRemote) {
      throw new ApiError('No API base URL configured. Set VITE_API_BASE_URL.', 503);
    }
    const response = await fetch(`${API_BASE_URL}${path}`, {
      ...init,
      headers: {
        'Content-Type': 'application/json',
        ...(init.headers ?? {}),
      },
    });
    const contentType = response.headers.get('content-type') ?? '';
    const payload = contentType.includes('application/json')
      ? await response.json()
      : await response.text();
    if (!response.ok) {
      throw new ApiError(
        typeof payload === 'object' && payload && 'detail' in payload
          ? String((payload as { detail: unknown }).detail)
          : `Request failed with status ${response.status}`,
        response.status,
        payload,
      );
    }
    return payload as T;
  },

  get<T>(path: string): Promise<T> {
    return this.request<T>(path, { method: 'GET' });
  },

  post<T>(path: string, body: unknown): Promise<T> {
    return this.request<T>(path, { method: 'POST', body: JSON.stringify(body) });
  },

  patch<T>(path: string, body: unknown): Promise<T> {
    return this.request<T>(path, { method: 'PATCH', body: JSON.stringify(body) });
  },
};

export function mockDelay(ms = 160): Promise<void> {
  return new Promise((resolve) => {
    window.setTimeout(resolve, ms);
  });
}
