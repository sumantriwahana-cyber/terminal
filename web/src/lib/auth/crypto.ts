import bcrypt from 'bcryptjs';
import { createHash, randomBytes } from 'node:crypto';

/**
 * Password hashing — bcrypt (cost 12) as allowed by the platform spec.
 * bcryptjs is used because it is pure JavaScript: no native build step is
 * required on any deployment target.
 */
const BCRYPT_COST = 12;

export async function hashPassword(plain: string): Promise<string> {
  return bcrypt.hash(plain, BCRYPT_COST);
}

export async function verifyPassword(plain: string, hash: string): Promise<boolean> {
  try {
    return await bcrypt.compare(plain, hash);
  } catch {
    return false;
  }
}

/** zxcvbn-lite strength policy enforced server-side. */
export function passwordPolicyIssues(password: string): string[] {
  const issues: string[] = [];
  if (password.length < 10) issues.push('Password must be at least 10 characters.');
  if (!/[a-z]/.test(password)) issues.push('Add at least one lowercase letter.');
  if (!/[A-Z]/.test(password)) issues.push('Add at least one uppercase letter.');
  if (!/[0-9]/.test(password)) issues.push('Add at least one digit.');
  if (!/[^A-Za-z0-9]/.test(password)) issues.push('Add at least one symbol.');
  const common = ['password', 'qwerty', '123456', 'quantum123', 'letmein'];
  if (common.some((c) => password.toLowerCase().includes(c))) issues.push('Password contains a common weak word.');
  return issues;
}

export function randomToken(bytes = 48): string {
  return randomBytes(bytes).toString('base64url');
}

export function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

/** Constant-time-ish comparison for token equality checks. */
export function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export function maskEmail(email: string): string {
  const [user, domain] = email.split('@');
  if (!domain) return '***';
  const visible = user.slice(0, 2);
  return `${visible}${'*'.repeat(Math.max(1, user.length - 2))}@${domain}`;
}
