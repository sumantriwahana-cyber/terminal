import { cookies } from 'next/headers';
import { assertCsrf, forbidden, unauthorized } from '../api/http';
import { featureRequiredMessage, type Feature } from '../billing/entitlements';
import { getAccessClaims, getUserById, CSRF_COOKIE, type SessionUser } from './session';
import type { AccessClaims } from './tokens';

export interface AuthContext {
  user: SessionUser;
  claims: AccessClaims;
}

/** Requires a valid session; throws a 401 ApiError otherwise. */
export async function requireAuth(): Promise<AuthContext> {
  const claims = await getAccessClaims();
  if (!claims) throw unauthorized('Sign in to continue');
  const user = await getUserById(claims.sub);
  if (!user) throw unauthorized('Session no longer valid');
  if (user.banned) throw forbidden('This account is suspended');
  return { user, claims };
}

export async function requireRole(roles: string[]): Promise<AuthContext> {
  const ctx = await requireAuth();
  if (!roles.includes(ctx.user.role)) throw forbidden('Insufficient role');
  return ctx;
}

export async function requireAdmin(): Promise<AuthContext> {
  return requireRole(['admin', 'super_admin']);
}

/**
 * Server-side entitlement gate. Every premium endpoint calls this — UI hiding
 * is never the boundary.
 */
export async function requireFeature(feature: Feature): Promise<AuthContext> {
  const ctx = await requireAuth();
  const allowed = featureRequiredMessage(ctx.user.plan, feature);
  if (!allowed.allowed) {
    throw forbidden(allowed.message);
  }
  return ctx;
}

/** Optional-auth helper for endpoints that work for guests but personalise. */
export async function optionalAuth(): Promise<AuthContext | null> {
  const claims = await getAccessClaims();
  if (!claims) return null;
  const user = await getUserById(claims.sub);
  if (!user || user.banned) return null;
  return { user, claims };
}

export async function enforceCsrf(req: Request): Promise<void> {
  const jar = await cookies();
  assertCsrf(req, jar.get(CSRF_COOKIE)?.value);
}
