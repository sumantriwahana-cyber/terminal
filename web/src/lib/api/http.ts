import { NextResponse } from 'next/server';
import { ZodError, type ZodType } from 'zod';

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: unknown;
  constructor(message: string, status = 400, code = 'BAD_REQUEST', details?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export const unauthorized = (msg = 'Authentication required') => new ApiError(msg, 401, 'UNAUTHORIZED');
export const forbidden = (msg = 'Not allowed') => new ApiError(msg, 403, 'FORBIDDEN');
export const notFound = (msg = 'Not found') => new ApiError(msg, 404, 'NOT_FOUND');
export const badRequest = (msg = 'Invalid request', details?: unknown) => new ApiError(msg, 400, 'BAD_REQUEST', details);
export const tooMany = (msg = 'Rate limit exceeded') => new ApiError(msg, 429, 'RATE_LIMITED');
export const upstream = (msg = 'Upstream provider error') => new ApiError(msg, 502, 'UPSTREAM_ERROR');

export function jsonOk<T>(data: T, init?: ResponseInit): NextResponse {
  return NextResponse.json({ ok: true, data }, { status: 200, ...init });
}

export function jsonError(err: unknown): NextResponse {
  if (err instanceof ApiError) {
    return NextResponse.json(
      { ok: false, error: { code: err.code, message: err.message, details: err.details ?? null } },
      { status: err.status },
    );
  }
  if (err instanceof ZodError) {
    return NextResponse.json(
      {
        ok: false,
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Request validation failed',
          details: err.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
        },
      },
      { status: 422 },
    );
  }
  const message = err instanceof Error ? err.message : 'Unexpected server error';
  const status = /not found/i.test(message) ? 404 : 500;
  if (status === 500) console.error('[api] unhandled error:', err);
  return NextResponse.json(
    { ok: false, error: { code: status === 500 ? 'INTERNAL_ERROR' : 'NOT_FOUND', message: status === 500 ? 'Internal server error' : message } },
    { status },
  );
}

/** Wrap a route handler with consistent error mapping. */
export function route<Args extends unknown[]>(
  handler: (...args: Args) => Promise<NextResponse | Response>,
): (...args: Args) => Promise<NextResponse | Response> {
  return async (...args: Args) => {
    try {
      return await handler(...args);
    } catch (err) {
      return jsonError(err);
    }
  };
}

export async function parseBody<T>(req: Request, schema: ZodType<T>): Promise<T> {
  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    throw badRequest('Request body must be valid JSON');
  }
  return schema.parse(raw);
}

export function parseQuery<T>(req: Request, schema: ZodType<T>): T {
  const url = new URL(req.url);
  const obj: Record<string, string> = {};
  url.searchParams.forEach((v, k) => {
    obj[k] = v;
  });
  return schema.parse(obj);
}

// ── In-memory rate limiting ─────────────────────────────────────────────────
interface Bucket {
  count: number;
  reset: number;
}
const buckets = new Map<string, Bucket>();

export function rateLimit(key: string, limit: number, windowMs: number): void {
  const nowMs = Date.now();
  const bucket = buckets.get(key);
  if (!bucket || bucket.reset < nowMs) {
    buckets.set(key, { count: 1, reset: nowMs + windowMs });
    return;
  }
  bucket.count++;
  if (bucket.count > limit) {
    throw tooMany(`Too many requests. Try again in ${Math.ceil((bucket.reset - nowMs) / 1000)}s.`);
  }
  if (buckets.size > 5000) {
    for (const [k, b] of buckets) if (b.reset < nowMs) buckets.delete(k);
  }
}

export function clientIp(req: Request): string {
  const h = req.headers;
  return (
    h.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    h.get('x-real-ip') ||
    'unknown'
  );
}

/** Double-submit CSRF check for cookie-authenticated mutations. */
export function assertCsrf(req: Request, cookieToken: string | undefined): void {
  if (req.headers.get('authorization')) return; // token clients are not cookie-based
  const header = req.headers.get('x-csrf-token');
  if (!cookieToken || !header || header !== cookieToken) {
    throw new ApiError('CSRF token missing or invalid', 403, 'CSRF_FAILED');
  }
}
