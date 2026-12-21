import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { DbClient } from './client';

/**
 * Minimal forward-only migration runner.
 * Migration files are plain SQL and are applied once, tracked in
 * `schema_migrations`. Statements are split on `;` at end-of-line, which is
 * safe for the DDL used here (no semicolons inside string literals).
 */
export function splitStatements(sql: string): string[] {
  return sql
    .split(/;\s*(?:\r?\n|$)/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0 && !/^--.*$/.test(s));
}

export async function runMigrations(
  db: DbClient,
  dir = join(process.cwd(), 'db', 'migrations'),
): Promise<{ applied: string[]; skipped: string[] }> {
  await db.exec(`CREATE TABLE IF NOT EXISTS schema_migrations (version TEXT PRIMARY KEY, applied_at BIGINT NOT NULL)`);
  const files = readdirSync(dir).filter((f) => f.endsWith('.sql')).sort();
  const applied: string[] = [];
  const skipped: string[] = [];

  const already = new Set(
    (await db.all<{ version: string }>('SELECT version FROM schema_migrations')).map((r) => r.version),
  );

  for (const file of files) {
    if (already.has(file)) {
      skipped.push(file);
      continue;
    }
    const sql = readFileSync(join(dir, file), 'utf8');
    for (const statement of splitStatements(sql)) {
      await db.exec(statement);
    }
    await db.run('INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)', [file, Date.now()]);
    applied.push(file);
  }
  return { applied, skipped };
}

let migrationPromise: Promise<void> | null = null;

/** Lazily ensure the schema exists (used by API routes in dev). */
export async function ensureMigrated(db: DbClient): Promise<void> {
  if (!migrationPromise) {
    migrationPromise = runMigrations(db)
      .then(() => undefined)
      .catch((err) => {
        migrationPromise = null;
        throw err;
      });
  }
  return migrationPromise;
}
