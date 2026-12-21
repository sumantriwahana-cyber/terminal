import { cookies } from 'next/headers';
import { getDb, newId } from '../db/client';
import { randomToken, sha256 } from './crypto';
import { accessTokenTtl, refreshTokenTtl, signAccessToken, verifyAccessToken, type AccessClaims } from './tokens';
import type { PlanId } from '../billing/plans';

export const ACCESS_COOKIE = 'qat_at';
export const REFRESH_COOKIE = 'qat_rt';
export const CSRF_COOKIE = 'qat_csrf';

function secureCookies(): boolean {
  return process.env.COOKIE_SECURE === 'true';
}

export interface SessionUser {
  id: string;
  email: string;
  name: string;
  role: string;
  plan: PlanId;
  emailVerified: boolean;
  banned: boolean;
  createdAt: number;
  trialEndsAt: number | null;
}

export interface SessionRow {
  id: string;
  user_id: string;
  refresh_token_hash: string;
  created_at: number;
  expires_at: number;
  revoked_at: number | null;
  user_agent: string | null;
  ip: string | null;
  last_seen_at: number | null;
}

interface UserRow {
  id: string;
  email: string;
  password_hash: string;
  name: string;
  role: string;
  plan: string;
  email_verified: number;
  banned: number;
  trial_ends_at: number | null;
  created_at: number;
}

export function toSessionUser(row: UserRow | Record<string, unknown>): SessionUser {
  const r = row as UserRow;
  return {
    id: r.id,
    email: r.email,
    name: r.name,
    role: r.role,
    plan: (r.plan as PlanId) ?? 'free',
    emailVerified: Boolean(r.email_verified),
    banned: Boolean(r.banned),
    createdAt: Number(r.created_at),
    trialEndsAt: r.trial_ends_at === null || r.trial_ends_at === undefined ? null : Number(r.trial_ends_at),
  };
}

export async function createSession(
  user: { id: string; email: string; role: string; plan: PlanId },
  meta: { userAgent?: string | null; ip?: string | null } = {},
): Promise<{ accessToken: string; refreshToken: string; csrfToken: string; sessionId: string }> {
  const db = await getDb();
  const sessionId = newId();
  const refreshToken = randomToken(48);
  const nowMs = Date.now();
  await db.run(
    `INSERT INTO sessions (id, user_id, refresh_token_hash, user_agent, ip, created_at, last_seen_at, expires_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [sessionId, user.id, sha256(refreshToken), meta.userAgent ?? null, meta.ip ?? null, nowMs, nowMs, nowMs + refreshTokenTtl() * 1000],
  );
  const accessToken = await signAccessToken({
    sub: user.id,
    email: user.email,
    role: user.role,
    plan: user.plan,
    sid: sessionId,
  });
  return { accessToken, refreshToken, csrfToken: randomToken(24), sessionId };
}

export async function setSessionCookies(tokens: {
  accessToken: string;
  refreshToken: string;
  csrfToken: string;
}): Promise<void> {
  const jar = await cookies();
  const secure = secureCookies();
  jar.set(ACCESS_COOKIE, tokens.accessToken, {
    httpOnly: true,
    sameSite: 'lax',
    secure,
    path: '/',
    maxAge: accessTokenTtl(),
  });
  jar.set(REFRESH_COOKIE, tokens.refreshToken, {
    httpOnly: true,
    sameSite: 'lax',
    secure,
    path: '/',
    maxAge: refreshTokenTtl(),
  });
  // Readable by the browser so the SPA can echo it in the X-CSRF-Token header.
  jar.set(CSRF_COOKIE, tokens.csrfToken, {
    httpOnly: false,
    sameSite: 'lax',
    secure,
    path: '/',
    maxAge: refreshTokenTtl(),
  });
}

export async function clearSessionCookies(): Promise<void> {
  const jar = await cookies();
  for (const name of [ACCESS_COOKIE, REFRESH_COOKIE, CSRF_COOKIE]) {
    jar.set(name, '', { httpOnly: name !== CSRF_COOKIE, sameSite: 'lax', secure: secureCookies(), path: '/', maxAge: 0 });
  }
}

export async function getAccessClaims(): Promise<AccessClaims | null> {
  const jar = await cookies();
  const token = jar.get(ACCESS_COOKIE)?.value;
  if (!token) return null;
  return verifyAccessToken(token);
}

export async function getUserById(userId: string): Promise<SessionUser | null> {
  const db = await getDb();
  const row = await db.get<UserRow>('SELECT * FROM users WHERE id = ?', [userId]);
  return row ? toSessionUser(row) : null;
}

/**
 * Reads the current user from the access-token cookie.
 * Returns null when unauthenticated, expired or banned. Callers that need
 * silent refresh should call `/api/auth/refresh` from the client first.
 */
export async function getCurrentUser(): Promise<SessionUser | null> {
  const claims = await getAccessClaims();
  if (!claims) return null;
  const db = await getDb();
  const session = await db.get<SessionRow>('SELECT * FROM sessions WHERE id = ?', [claims.sid]);
  if (!session || session.revoked_at !== null) return null;
  const user = await getUserById(claims.sub);
  if (!user || user.banned) return null;
  return user;
}

export interface RotateResult {
  accessToken: string;
  refreshToken: string;
  csrfToken: string;
  sessionId: string;
  user: SessionUser;
}

/** Refresh-token rotation: old token is invalidated, a new pair is issued. */
export async function rotateRefreshToken(refreshToken: string): Promise<RotateResult | null> {
  const db = await getDb();
  const hash = sha256(refreshToken);
  const session = await db.get<SessionRow>('SELECT * FROM sessions WHERE refresh_token_hash = ?', [hash]);
  if (!session) return null;
  if (session.revoked_at !== null) return null;
  if (Number(session.expires_at) < Date.now()) return null;
  const user = await getUserById(session.user_id);
  if (!user || user.banned) return null;

  const nextToken = randomToken(48);
  await db.run('UPDATE sessions SET refresh_token_hash = ?, last_seen_at = ? WHERE id = ?', [
    sha256(nextToken),
    Date.now(),
    session.id,
  ]);
  const accessToken = await signAccessToken({
    sub: user.id,
    email: user.email,
    role: user.role,
    plan: user.plan,
    sid: session.id,
  });
  return {
    accessToken,
    refreshToken: nextToken,
    csrfToken: randomToken(24),
    sessionId: session.id,
    user,
  };
}

export async function revokeSession(sessionId: string): Promise<void> {
  const db = await getDb();
  await db.run('UPDATE sessions SET revoked_at = ? WHERE id = ?', [Date.now(), sessionId]);
}

export async function revokeAllSessions(userId: string, exceptSessionId?: string): Promise<void> {
  const db = await getDb();
  if (exceptSessionId) {
    await db.run('UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND id <> ?', [Date.now(), userId, exceptSessionId]);
  } else {
    await db.run('UPDATE sessions SET revoked_at = ? WHERE user_id = ?', [Date.now(), userId]);
  }
}

export async function listSessions(userId: string) {
  const db = await getDb();
  const rows = await db.all<SessionRow>(
    `SELECT * FROM sessions WHERE user_id = ? AND revoked_at IS NULL AND expires_at > ? ORDER BY last_seen_at DESC`,
    [userId, Date.now()],
  );
  return rows.map((r) => ({
    id: r.id,
    createdAt: Number(r.created_at),
    lastSeenAt: r.last_seen_at === null ? null : Number(r.last_seen_at),
    expiresAt: Number(r.expires_at),
    userAgent: r.user_agent,
    ip: r.ip,
  }));
}
