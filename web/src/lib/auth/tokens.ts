import { SignJWT, jwtVerify, type JWTPayload } from 'jose';
import type { PlanId } from '../billing/plans';

const DEV_SECRET = 'dev-only-insecure-secret-change-me-please-32chars-min';

function secretKey(): Uint8Array {
  const secret = process.env.AUTH_SECRET?.trim() || DEV_SECRET;
  if (secret.length < 32) {
    // Fail loudly rather than silently running with a weak secret.
    throw new Error('AUTH_SECRET must be at least 32 characters long');
  }
  return new TextEncoder().encode(secret);
}

export function accessTokenTtl(): number {
  return Number(process.env.ACCESS_TOKEN_TTL_SECONDS ?? 900);
}

export function refreshTokenTtl(): number {
  return Number(process.env.REFRESH_TOKEN_TTL_SECONDS ?? 2_592_000);
}

export interface AccessClaims extends JWTPayload {
  sub: string;
  email: string;
  role: string;
  plan: PlanId;
  sid: string;
}

export async function signAccessToken(claims: Omit<AccessClaims, 'iat' | 'exp'>): Promise<string> {
  const ttl = accessTokenTtl();
  return new SignJWT({ ...claims })
    .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
    .setIssuedAt()
    .setIssuer('quantum-ai-terminal')
    .setAudience('quantum-terminal-web')
    .setExpirationTime(`${ttl}s`)
    .sign(secretKey());
}

export async function verifyAccessToken(token: string): Promise<AccessClaims | null> {
  try {
    const { payload } = await jwtVerify(token, secretKey(), {
      issuer: 'quantum-ai-terminal',
      audience: 'quantum-terminal-web',
    });
    if (!payload.sub || typeof payload.sid !== 'string') return null;
    return payload as AccessClaims;
  } catch {
    return null;
  }
}
