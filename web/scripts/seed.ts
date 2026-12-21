/* eslint-disable no-console */
import { getDb, closeDb, newId } from '../src/lib/db/client';
import { runMigrations } from '../src/lib/db/migrate';
import { hashPassword } from '../src/lib/auth/crypto';

/**
 * Seeds the platform: schema, feature flags, a demo announcement and the first
 * SUPER_ADMIN account from SEED_ADMIN_EMAIL / SEED_ADMIN_PASSWORD.
 * Idempotent — safe to run repeatedly.
 */
async function main() {
  const db = await getDb();
  await runMigrations(db);
  const nowMs = Date.now();

  const flags: Array<[string, string, string]> = [
    ['mt5_live_execution', 'false', 'Master switch: MT5 live order routing is disabled platform-wide.'],
    ['ai_llm_enabled', 'true', 'Allow LLM providers when API keys are configured server-side.'],
    ['paper_trading_enabled', 'true', 'Enable the paper-trading simulator.'],
    ['payments_enabled', 'false', 'Enable payment checkout. Must be true only with verified webhooks.'],
    ['signup_enabled', 'true', 'Allow public registration.'],
    ['maintenance_mode', 'false', 'Show maintenance banner and block trading endpoints.'],
  ];
  for (const [key, value, description] of flags) {
    const existing = await db.get('SELECT key FROM feature_flags WHERE key = ?', [key]);
    if (!existing) {
      await db.run('INSERT INTO feature_flags (key, value, description, updated_at) VALUES (?, ?, ?, ?)', [key, value, description, nowMs]);
    }
  }

  const announcement = await db.get('SELECT id FROM announcements LIMIT 1');
  if (!announcement) {
    await db.run('INSERT INTO announcements (id, title, body, level, active, created_at) VALUES (?, ?, ?, ?, ?, ?)', [
      newId(),
      'Welcome to QUANTUM AI TRADING TERMINAL',
      'Demo environments default to a clearly-labelled SIMULATED market feed. Configure MARKET_DATA_PROVIDERS and your MT5 gateway for live data.',
      'info',
      1,
      nowMs,
    ]);
  }

  const email = (process.env.SEED_ADMIN_EMAIL ?? 'admin@quantum.local').toLowerCase();
  const password = process.env.SEED_ADMIN_PASSWORD ?? 'ChangeMe!Quantum2026';
  const existing = await db.get<{ id: string }>('SELECT id FROM users WHERE email = ?', [email]);
  if (existing) {
    await db.run('UPDATE users SET role = ?, plan = ?, email_verified = 1, updated_at = ? WHERE id = ?', [
      'super_admin', 'admin', nowMs, existing.id,
    ]);
    console.log(`[seed] promoted existing account ${email} to super_admin`);
  } else {
    const id = newId();
    await db.run(
      `INSERT INTO users (id, email, password_hash, name, role, plan, email_verified, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, email, await hashPassword(password), 'Platform Admin', 'super_admin', 'admin', 1, nowMs, nowMs],
    );
    console.log(`[seed] created super_admin ${email} (change the password after first login!)`);
  }

  const counts = {
    users: (await db.get<{ c: number }>('SELECT COUNT(*) AS c FROM users'))?.c ?? 0,
    plans: (await db.all('SELECT plan, COUNT(*) AS c FROM users GROUP BY plan')).length,
  };
  console.log('[seed] users:', counts.users);
  await closeDb();
}

main().catch((err) => {
  console.error('[seed] failed', err);
  process.exit(1);
});
