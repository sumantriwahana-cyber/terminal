import { z } from 'zod';
import { route, jsonOk, parseBody } from '@/lib/api/http';
import { requireFeature, enforceCsrf } from '@/lib/auth/guard';
import { openPosition, syncStopsAndTargets } from '@/lib/paper/engine';
import { db } from '@/lib/db/ready';
import { getOrCreateAccount } from '@/lib/paper/engine';

export const runtime = 'nodejs';

/** Market orders only. Pending/limit orders are not implemented yet. */
const schema = z.object({
  symbol: z.string().min(1).max(24),
  side: z.enum(['buy', 'sell']),
  volume: z.number().positive().max(100),
  stopLoss: z.number().positive().nullable().optional(),
  takeProfit: z.number().positive().nullable().optional(),
});

export const GET = route(async () => {
  const { user } = await requireFeature('paper.trading');
  const client = await db();
  const account = await getOrCreateAccount(user.id);
  const orders = await client.all('SELECT * FROM paper_orders WHERE account_id = ? ORDER BY created_at DESC LIMIT 100', [account.id]);
  const triggered = await syncStopsAndTargets(user.id);
  return jsonOk({ orders, triggeredStops: triggered });
});

export const POST = route(async (req: Request) => {
  await enforceCsrf(req);
  const { user } = await requireFeature('paper.trading');
  const body = await parseBody(req, schema);
  const position = await openPosition(user.id, { ...body, direction: body.side });
  return jsonOk({ order: { status: 'filled', side: body.side, symbol: body.symbol, volume: body.volume }, position });
});
