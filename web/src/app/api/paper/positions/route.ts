import { z } from 'zod';
import { route, jsonOk, parseBody } from '@/lib/api/http';
import { requireFeature, enforceCsrf } from '@/lib/auth/guard';
import { getAccountState, openPosition } from '@/lib/paper/engine';

export const runtime = 'nodejs';

export const GET = route(async () => {
  const { user } = await requireFeature('paper.trading');
  const state = await getAccountState(user.id);
  return jsonOk({ positions: state.positions, account: state.account, floatingPnl: state.floatingPnl });
});

const schema = z.object({
  symbol: z.string().min(1).max(24),
  direction: z.enum(['buy', 'sell']),
  volume: z.number().positive().max(100),
  stopLoss: z.number().positive().nullable().optional(),
  takeProfit: z.number().positive().nullable().optional(),
  source: z.enum(['manual', 'signal', 'alert']).optional(),
  note: z.string().max(400).optional(),
});

export const POST = route(async (req: Request) => {
  await enforceCsrf(req);
  const { user } = await requireFeature('paper.trading');
  const body = await parseBody(req, schema);
  const position = await openPosition(user.id, body);
  return jsonOk({ position, note: 'Paper fill executed against the current provider bid/ask.' });
});
