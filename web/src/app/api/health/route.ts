import { route, jsonOk } from '@/lib/api/http';
import { getDb, databaseUrlForLog } from '@/lib/db/client';
import { getProviderStatus } from '@/lib/market/service';
import { aiProviderStatus } from '@/lib/ai/providers';
import { probeMt5Gateway } from '@/lib/market/providers/mt5gateway';

export const runtime = 'nodejs';

export const GET = route(async () => {
  const started = Date.now();
  let dbOk = false;
  let dbError: string | null = null;
  try {
    const db = await getDb();
    await db.get('SELECT 1 AS ok');
    dbOk = true;
  } catch (err) {
    dbError = err instanceof Error ? err.message : 'database unavailable';
  }
  const gateway = await probeMt5Gateway();
  return jsonOk({
    status: dbOk ? 'ok' : 'down',
    time: new Date().toISOString(),
    latencyMs: Date.now() - started,
    version: '1.0.0',
    database: { ok: dbOk, error: dbError, target: databaseUrlForLog() },
    providers: getProviderStatus(),
    aiProviders: aiProviderStatus(),
    mt5Gateway: gateway,
    notes: dbOk ? [] : ['Database unavailable: auth, watchlists and paper trading will fail.'],
  });
});
