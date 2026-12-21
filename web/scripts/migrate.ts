/* eslint-disable no-console */
import { getDb, closeDb, databaseUrlForLog } from '../src/lib/db/client';
import { runMigrations } from '../src/lib/db/migrate';

async function main() {
  const reset = process.argv.includes('--reset');
  const db = await getDb();
  console.log(`[migrate] dialect=${db.dialect} target=${databaseUrlForLog()}`);
  if (reset && db.dialect === 'sqlite') {
    console.log('[migrate] dropping all tables (--reset)');
    const rows = await db.all<{ name: string }>(
      "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'",
    );
    for (const row of rows) await db.exec(`DROP TABLE IF EXISTS "${row.name}"`);
  }
  const result = await runMigrations(db);
  console.log(`[migrate] applied: ${result.applied.length ? result.applied.join(', ') : 'none'}`);
  console.log(`[migrate] already applied: ${result.skipped.join(', ') || 'none'}`);
  await closeDb();
}

main().catch((err) => {
  console.error('[migrate] failed', err);
  process.exit(1);
});
