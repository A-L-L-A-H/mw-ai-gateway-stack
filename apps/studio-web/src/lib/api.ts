/** Cookie-only session. No JWT or key is ever stored in the browser. */
export interface SessionUser {
  id: string;
  email: string;
  role: 'ADMIN' | 'USER';
  tier: 'PENGANGGURAN' | 'HUSTLER' | 'SULTAN' | 'SINDIKAT';
  language?: 'id' | 'en';
}

export const API_BASE = '/api';
export const EDGE_API_BASE = 'https://calo-api.e-isp.id/v1';
export const DEFAULT_MODEL = 'calo-tuyul';

export interface RequestError {
  code: string;
  messageKey: string;
  params?: Record<string, string | number | boolean> | undefined;
  requestId: string;
}

export class ApiError extends Error {
  readonly code: string;
  readonly messageKey: string;
  readonly params?: Record<string, string | number | boolean> | undefined;
  readonly requestId: string;

  constructor(error: RequestError) {
    super(error.code);
    this.code = error.code;
    this.messageKey = error.messageKey;
    this.params = error.params;
    this.requestId = error.requestId;
  }
}

/** Formats an error code + messageKey + params using the active dictionary. */
export type ErrorTranslator = (messageKey: string, params?: Record<string, string | number | boolean>) => string;

export async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(`${API_BASE}${path}`, {
    ...init,
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', ...init.headers },
  });
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const envelope = body as { error?: RequestError } | null;
    const server = envelope?.error;
    if (server) {
      const code = server.code ?? server.messageKey.replace(/^error\./, '').toUpperCase();
      throw new ApiError({
        code,
        messageKey: server.messageKey.startsWith('errors.')
          ? server.messageKey
          : `errors.${server.messageKey.startsWith('error.') ? server.messageKey.slice(6).toUpperCase() : server.messageKey.toUpperCase()}`,
        params: server.params,
        requestId: server.requestId,
      });
    }
    throw new ApiError({ code: 'INTERNAL_ERROR', messageKey: 'errors.INTERNAL_ERROR', requestId: '' });
  }
  return body as T;
}

export function describeError(error: unknown, translate: ErrorTranslator): string {
  if (error instanceof ApiError) return translate(error.messageKey, error.params);
  return translate('errors.INTERNAL_ERROR');
}
