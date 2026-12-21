/**
 * Database integration checks.
 *
 * Run with `npm run test:db` (tsx). This lives outside Vitest because Vite's
 * transform pipeline cannot load Node's experimental `node:sqlite` builtin;
 * every other suite is pure TypeScript and runs under Vitest.
 */
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dir = mkdtempSync(join(tmpdir(), 'quantum-db-'));
process.env.DATABASE_URL = `file:${join(dir, 'integration.db')}`;
process.env.AUTH_SECRET = 'integration-test-secret-at-least-32-characters';

async function main() {
  const { getDb, closeDb } = await import('../src/lib/db/client');
  const { runMigrations } = await import('../src/lib/db/migrate');

  const db = await getDb();

  const first = await runMigrations(db);
  assert.ok(first.applied.length + first.skipped.length > 0, 'migrations should report a schema state');
  const second = await runMigrations(db);
  assert.equal(second.applied.length, 0, 'migrations must be idempotent');

  const now = Date.now();
  await db.run(
    `INSERT INTO users (id, email, password_hash, name, role, plan, email_verified, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ['it-user-1', 'integration@test.local', 'hash', 'Integration', 'user', 'free', 0, now, now],
  );
  const row = await db.get<{ email: string; plan: string }>('SELECT email, plan FROM users WHERE id = ?', ['it-user-1']);
  assert.equal(row?.email, 'integration@test.local');
  assert.equal(row?.plan, 'free');

  const updated = await db.run('UPDATE users SET plan = ? WHERE id = ?', ['pro', 'it-user-1']);
  assert.equal(updated.changes, 1);
  assert.equal((await db.get<{ plan: string }>('SELECT plan FROM users WHERE id = ?', ['it-user-1']))?.plan, 'pro');

  await assert.rejects(
    db.run(
      `INSERT INTO users (id, email, password_hash, name, role, plan, email_verified, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ['it-user-2', 'integration@test.local', 'hash', 'Duplicate', 'user', 'free', 0, now, now],
    ),
    'unique email constraint must reject duplicates',
  );

  const tables = await db.all<{ name: string }>(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name",
  );
  for (const required of ['users', 'sessions', 'alerts', 'paper_positions', 'backtest_runs', 'audit_logs', 'journal_entries']) {
    assert.ok(tables.some((t) => t.name === required), `expected table ${required}`);
  }

  await closeDb();
  console.log(`[db] integration checks passed (${tables.length} tables)`);
}

main().catch((error) => {
  console.error('[db] integration checks failed', error);
  process.exit(1);
});
