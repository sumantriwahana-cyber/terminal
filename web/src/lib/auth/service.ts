import { getDb, newId } from '../db/client';
import { badRequest, unauthorized, ApiError } from '../api/http';
import { hashPassword, passwordPolicyIssues, randomToken, sha256, verifyPassword } from './crypto';
import { toSessionUser, type SessionUser } from './session';
import type { PlanId } from '../billing/plans';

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

export function normaliseEmail(email: string): string {
  return email.trim().toLowerCase();
}

export interface RegisterInput {
  email: string;
  password: string;
  name: string;
}

export interface RegisterResult {
  user: SessionUser;
  verificationToken: string | null;
  warnings: string[];
}

export async function registerUser(input: RegisterInput): Promise<RegisterResult> {
  const db = await getDb();
  const email = normaliseEmail(input.email);
  const issues = passwordPolicyIssues(input.password);
  if (issues.length) throw new ApiError(issues.join(' '), 422, 'WEAK_PASSWORD', { issues });

  const existing = await db.get<UserRow>('SELECT * FROM users WHERE email = ?', [email]);
  if (existing) throw new ApiError('An account with this email already exists', 409, 'EMAIL_TAKEN');

  const id = newId();
  const nowMs = Date.now();
  const passwordHash = await hashPassword(input.password);
  await db.run(
    `INSERT INTO users (id, email, password_hash, name, role, plan, email_verified, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [id, email, passwordHash, input.name.trim(), 'member', 'free', 0, nowMs, nowMs],
  );

  // Verification token (hashed at rest).
  const token = randomToken(32);
  await db.run(
    `INSERT INTO email_tokens (id, user_id, token_hash, kind, expires_at, created_at) VALUES (?, ?, ?, ?, ?, ?)`,
    [newId(), id, sha256(token), 'verify_email', nowMs + 1000 * 60 * 60 * 24, nowMs],
  );

  // Starter watchlist.
  const watchlistId = newId();
  await db.run('INSERT INTO watchlists (id, user_id, name, sort_order, created_at) VALUES (?, ?, ?, ?, ?)', [
    watchlistId, id, 'My watchlist', 0, nowMs,
  ]);
  for (const [index, symbol] of ['XAUUSD', 'EURUSD', 'BTCUSD', 'NAS100', 'USOIL'].entries()) {
    await db.run('INSERT INTO watchlist_items (id, watchlist_id, symbol, sort_order, created_at) VALUES (?, ?, ?, ?, ?)', [
      newId(), watchlistId, symbol, index, nowMs,
    ]);
  }

  // Paper-trading account is provisioned lazily on first use.
  const row = await db.get<UserRow>('SELECT * FROM users WHERE id = ?', [id]);
  return {
    user: toSessionUser(row as UserRow),
    verificationToken: token,
    warnings: ['Email verification is required to unlock account recovery. Check your inbox or the dev outbox endpoint.'],
  };
}

export async function authenticate(email: string, password: string): Promise<SessionUser> {
  const db = await getDb();
  const row = await db.get<UserRow>('SELECT * FROM users WHERE email = ?', [normaliseEmail(email)]);
  // Constant-ish work whether or not the account exists.
  const hash = row?.password_hash ?? '$2a$12$invalidinvalidinvalidinvalidinvalidinvalidinvalidinvalidinv';
  const valid = await verifyPassword(password, hash);
  if (!row || !valid) throw unauthorized('Invalid email or password');
  if (row.banned) throw new ApiError('This account is suspended', 403, 'ACCOUNT_BANNED');
  await db.run('UPDATE users SET last_login_at = ?, updated_at = ? WHERE id = ?', [Date.now(), Date.now(), row.id]);
  return toSessionUser(row);
}

export async function requestPasswordReset(email: string): Promise<{ token: string | null }> {
  const db = await getDb();
  const row = await db.get<UserRow>('SELECT * FROM users WHERE email = ?', [normaliseEmail(email)]);
  if (!row) return { token: null }; // never reveal account existence
  const token = randomToken(32);
  const nowMs = Date.now();
  await db.run(
    `INSERT INTO password_resets (id, user_id, token_hash, expires_at, created_at) VALUES (?, ?, ?, ?, ?)`,
    [newId(), row.id, sha256(token), nowMs + 1000 * 60 * 30, nowMs],
  );
  return { token };
}

export async function resetPassword(token: string, newPassword: string): Promise<void> {
  const db = await getDb();
  const issues = passwordPolicyIssues(newPassword);
  if (issues.length) throw new ApiError(issues.join(' '), 422, 'WEAK_PASSWORD', { issues });
  const row = await db.get<{ id: string; user_id: string; expires_at: number; consumed_at: number | null }>(
    'SELECT * FROM password_resets WHERE token_hash = ?',
    [sha256(token)],
  );
  if (!row || row.consumed_at !== null) throw badRequest('Reset link is invalid or already used');
  if (Number(row.expires_at) < Date.now()) throw badRequest('Reset link has expired');
  const hash = await hashPassword(newPassword);
  const nowMs = Date.now();
  await db.run('UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?', [hash, nowMs, row.user_id]);
  await db.run('UPDATE password_resets SET consumed_at = ? WHERE id = ?', [nowMs, row.id]);
  // Invalidate every session after a password change.
  await db.run('UPDATE sessions SET revoked_at = ? WHERE user_id = ?', [nowMs, row.user_id]);
}

export async function verifyEmailToken(token: string): Promise<SessionUser> {
  const db = await getDb();
  const row = await db.get<{ id: string; user_id: string; expires_at: number; consumed_at: number | null }>(
    "SELECT * FROM email_tokens WHERE token_hash = ? AND kind = 'verify_email'",
    [sha256(token)],
  );
  if (!row || row.consumed_at !== null) throw badRequest('Verification link is invalid or already used');
  if (Number(row.expires_at) < Date.now()) throw badRequest('Verification link has expired');
  const nowMs = Date.now();
  await db.run('UPDATE users SET email_verified = 1, updated_at = ? WHERE id = ?', [nowMs, row.user_id]);
  await db.run('UPDATE email_tokens SET consumed_at = ? WHERE id = ?', [nowMs, row.id]);
  const user = await db.get<UserRow>('SELECT * FROM users WHERE id = ?', [row.user_id]);
  if (!user) throw new ApiError('Account not found', 404, 'NOT_FOUND');
  return toSessionUser(user);
}

export async function changePassword(userId: string, currentPassword: string, newPassword: string): Promise<void> {
  const db = await getDb();
  const row = await db.get<UserRow>('SELECT * FROM users WHERE id = ?', [userId]);
  if (!row) throw new ApiError('Account not found', 404, 'NOT_FOUND');
  const valid = await verifyPassword(currentPassword, row.password_hash);
  if (!valid) throw unauthorized('Current password is incorrect');
  const issues = passwordPolicyIssues(newPassword);
  if (issues.length) throw new ApiError(issues.join(' '), 422, 'WEAK_PASSWORD', { issues });
  const hash = await hashPassword(newPassword);
  await db.run('UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?', [hash, Date.now(), userId]);
}

export async function updateProfile(userId: string, patch: { name?: string; timezone?: string; locale?: string }): Promise<SessionUser> {
  const db = await getDb();
  const fields: string[] = [];
  const values: unknown[] = [];
  if (patch.name !== undefined) { fields.push('name = ?'); values.push(patch.name.trim()); }
  if (patch.timezone !== undefined) { fields.push('timezone = ?'); values.push(patch.timezone); }
  if (patch.locale !== undefined) { fields.push('locale = ?'); values.push(patch.locale); }
  if (!fields.length) throw badRequest('Nothing to update');
  fields.push('updated_at = ?');
  values.push(Date.now(), userId);
  await db.run(`UPDATE users SET ${fields.join(', ')} WHERE id = ?`, values);
  const row = await db.get<UserRow>('SELECT * FROM users WHERE id = ?', [userId]);
  return toSessionUser(row as UserRow);
}

export async function deleteAccount(userId: string): Promise<void> {
  const db = await getDb();
  const nowMs = Date.now();
  // Anonymise rather than hard-delete to preserve audit integrity, then purge
  // all user-owned data tables. Sessions are revoked immediately.
  const placeholder = `deleted+${userId}@quantum.local`;
  await db.run(
    `UPDATE users SET email = ?, name = 'Deleted member', password_hash = ?, banned = 1, updated_at = ? WHERE id = ?`,
    [placeholder, randomToken(32), nowMs, userId],
  );
  await db.run('UPDATE sessions SET revoked_at = ? WHERE user_id = ?', [nowMs, userId]);
  for (const table of ['watchlists', 'watchlist_items', 'layouts', 'drawings', 'alerts', 'alert_events', 'custom_indicators', 'journal_entries', 'notifications', 'charts_state']) {
    if (table === 'watchlist_items') {
      await db.run('DELETE FROM watchlist_items WHERE watchlist_id IN (SELECT id FROM watchlists WHERE user_id = ?)', [userId]);
      continue;
    }
    await db.run(`DELETE FROM ${table} WHERE user_id = ?`, [userId]);
  }
  await db.run('DELETE FROM paper_positions WHERE account_id IN (SELECT id FROM paper_accounts WHERE user_id = ?)', [userId]);
  await db.run('DELETE FROM paper_orders WHERE account_id IN (SELECT id FROM paper_accounts WHERE user_id = ?)', [userId]);
  await db.run('DELETE FROM paper_accounts WHERE user_id = ?', [userId]);
}

export async function setUserPlan(userId: string, plan: PlanId): Promise<void> {
  const db = await getDb();
  await db.run('UPDATE users SET plan = ?, role = ? WHERE id = ?', [plan, plan === 'admin' ? 'admin' : 'member', userId]);
}
