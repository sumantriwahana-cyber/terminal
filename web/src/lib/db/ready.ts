import { getDb, type DbClient } from './client';
import { ensureMigrated } from './migrate';

/** Returns a migrated database client (schema auto-created on first use in dev). */
export async function db(): Promise<DbClient> {
  const client = await getDb();
  await ensureMigrated(client);
  return client;
}

export { newId, now } from './client';
export type { DbClient } from './client';
