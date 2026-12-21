/** Typed browser API client with CSRF double-submit and one-shot refresh retry. */
export interface ApiEnvelope<T> {
  ok: boolean;
  data: T;
  error?: { code: string; message: string; details?: unknown };
}

export class ApiClientError extends Error {
  readonly code: string;
  readonly status: number;
  readonly details?: unknown;
  constructor(message: string, code: string, status: number, details?: unknown) {
    super(message);
    this.name = 'ApiClientError';
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

let csrfToken: string | null = null;
export function setCsrfToken(token: string | null) {
  csrfToken = token;
}

async function rawRequest(path: string, init: RequestInit): Promise<Response> {
  return fetch(path, {
    ...init,
    credentials: 'same-origin',
    headers: {
      accept: 'application/json',
      ...(init.body ? { 'content-type': 'application/json' } : {}),
      ...(csrfToken ? { 'x-csrf-token': csrfToken } : {}),
      ...(init.headers ?? {}),
    },
  });
}

async function parse<T>(res: Response): Promise<T> {
  let body: ApiEnvelope<T> | null = null;
  try {
    body = (await res.json()) as ApiEnvelope<T>;
  } catch {
    body = null;
  }
  if (!res.ok || !body || body.ok === false) {
    const message = body?.error?.message ?? `Request failed (${res.status})`;
    throw new ApiClientError(message, body?.error?.code ?? 'HTTP_ERROR', res.status, body?.error?.details);
  }
  return body.data;
}

async function request<T>(path: string, init: RequestInit, retryOn401 = true): Promise<T> {
  let res = await rawRequest(path, init);
  if (res.status === 401 && retryOn401 && !path.startsWith('/api/auth/')) {
    const refreshed = await rawRequest('/api/auth/refresh', { method: 'POST' });
    if (refreshed.ok) {
      const data = (await refreshed.json()) as ApiEnvelope<{ csrfToken: string }>;
      if (data?.data?.csrfToken) setCsrfToken(data.data.csrfToken);
      res = await rawRequest(path, init);
    }
  }
  return parse<T>(res);
}

export const api = {
  get: <T>(path: string) => request<T>(path, { method: 'GET' }),
  post: <T>(path: string, body?: unknown) => request<T>(path, { method: 'POST', body: body === undefined ? undefined : JSON.stringify(body) }),
  patch: <T>(path: string, body?: unknown) => request<T>(path, { method: 'PATCH', body: body === undefined ? undefined : JSON.stringify(body) }),
  delete: <T>(path: string, body?: unknown) => request<T>(path, { method: 'DELETE', body: body === undefined ? undefined : JSON.stringify(body) }),
};
