/**
 * Authenticated HTTP client for the Eternals Node/Express backend.
 */
const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL ?? 'http://127.0.0.1:4000/api').replace(/\/$/, '');

export const TOKEN_STORAGE_KEY = 'eternals-auth-token';

export class ApiError extends Error {
  status: number;
  code: string;
  details?: unknown;
  payload: unknown;

  constructor(message: string, status: number, code = 'ERROR', payload?: unknown, details?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
    this.payload = payload;
  }
}

let unauthorizedHandler: (() => void) | null = null;

export function setUnauthorizedHandler(handler: (() => void) | null) {
  unauthorizedHandler = handler;
}

export function getAuthToken(): string | null {
  try {
    return window.localStorage.getItem(TOKEN_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function setAuthToken(token: string | null) {
  try {
    if (token) window.localStorage.setItem(TOKEN_STORAGE_KEY, token);
    else window.localStorage.removeItem(TOKEN_STORAGE_KEY);
  } catch {
    // Ignore storage errors in restricted environments.
  }
}

function parseErrorPayload(payload: unknown, status: number): { message: string; code: string; details?: unknown } {
  if (typeof payload === 'object' && payload !== null) {
    if ('error' in payload && typeof (payload as { error: unknown }).error === 'object' && (payload as { error: unknown }).error !== null) {
      const err = (payload as { error: { message?: unknown; code?: unknown; details?: unknown } }).error;
      return {
        message: typeof err.message === 'string' && err.message ? err.message : `Request failed (${status})`,
        code: typeof err.code === 'string' ? err.code : 'ERROR',
        details: err.details,
      };
    }
    if ('message' in payload && typeof (payload as { message: unknown }).message === 'string') {
      return { message: (payload as { message: string }).message, code: 'ERROR' };
    }
  }
  return { message: `Request failed with status ${status}`, code: 'ERROR' };
}

export const apiClient = {
  baseUrl: API_BASE_URL,

  async request<T>(path: string, init: RequestInit = {}): Promise<T> {
    const token = getAuthToken();
    const isFormData = init.body instanceof FormData;
    const headers: Record<string, string> = {
      ...(isFormData ? {} : { 'Content-Type': 'application/json' }),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...((init.headers as Record<string, string> | undefined) ?? {}),
    };

    let response: Response;
    try {
      response = await fetch(`${API_BASE_URL}${path}`, {
        ...init,
        headers,
      });
    } catch {
      throw new ApiError(
        'Cannot reach the Eternals backend server. Make sure the backend is running on port 4000.',
        0,
        'NETWORK_ERROR',
      );
    }

    const contentType = response.headers.get('content-type') ?? '';
    const payload = contentType.includes('application/json')
      ? await response.json()
      : await response.text();

    if (!response.ok) {
      const parsed = parseErrorPayload(payload, response.status);
      if (response.status === 401 && unauthorizedHandler && !path.startsWith('/auth/login') && !path.startsWith('/auth/register')) {
        unauthorizedHandler();
      }
      throw new ApiError(parsed.message, response.status, parsed.code, payload, parsed.details);
    }

    return payload as T;
  },

  get<T>(path: string): Promise<T> {
    return this.request<T>(path, { method: 'GET' });
  },

  post<T>(path: string, body?: unknown): Promise<T> {
    return this.request<T>(path, {
      method: 'POST',
      body: body === undefined ? undefined : body instanceof FormData ? body : JSON.stringify(body),
    });
  },

  patch<T>(path: string, body: unknown): Promise<T> {
    return this.request<T>(path, { method: 'PATCH', body: JSON.stringify(body) });
  },

  delete<T>(path: string): Promise<T> {
    return this.request<T>(path, { method: 'DELETE' });
  },

  async download(path: string, fallbackFilename: string): Promise<void> {
    const token = getAuthToken();
    const response = await fetch(`${API_BASE_URL}${path}`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (!response.ok) {
      let message = `Download failed (${response.status})`;
      try {
        const json = await response.json();
        message = parseErrorPayload(json, response.status).message;
      } catch {
        // Keep default message.
      }
      throw new ApiError(message, response.status);
    }
    const blob = await response.blob();
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = fallbackFilename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  },

  async fetchBlobUrl(path: string): Promise<string> {
    const token = getAuthToken();
    const response = await fetch(`${API_BASE_URL}${path}`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (!response.ok) {
      throw new ApiError(`Unable to load file preview (${response.status})`, response.status);
    }
    const blob = await response.blob();
    return URL.createObjectURL(blob);
  },
};
