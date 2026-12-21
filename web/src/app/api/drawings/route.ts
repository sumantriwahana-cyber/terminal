import { z } from 'zod';
import { route, jsonOk, parseBody, parseQuery } from '@/lib/api/http';
import { requireAuth, enforceCsrf } from '@/lib/auth/guard';
import { db } from '@/lib/db/ready';
import { newId } from '@/lib/db/client';

export const runtime = 'nodejs';

const querySchema = z.object({ symbol: z.string().max(24), timeframe: z.string().max(6).optional() });

export const GET = route(async (req: Request) => {
  const { user } = await requireAuth();
  const { symbol, timeframe } = parseQuery(req, querySchema);
  const client = await db();
  const rows = timeframe
    ? await client.all('SELECT * FROM drawings WHERE user_id = ? AND symbol = ? AND timeframe = ? ORDER BY created_at', [user.id, symbol.toUpperCase(), timeframe])
    : await client.all('SELECT * FROM drawings WHERE user_id = ? AND symbol = ? ORDER BY created_at', [user.id, symbol.toUpperCase()]);
  return jsonOk({ drawings: rows.map((r) => ({ ...(r as object), payload: JSON.parse((r as { payload_json: string }).payload_json) })) });
});

const schema = z.object({
  symbol: z.string().min(1).max(24),
  timeframe: z.string().min(1).max(6),
  tool: z.enum([
    'trend-line', 'ray', 'horizontal', 'vertical', 'rectangle', 'fib-retracement', 'measure',
    'long-position', 'short-position', 'text', 'arrow', 'ellipse', 'triangle', 'channel', 'brush',
  ]),
  payload: z.record(z.unknown()),
});

export const POST = route(async (req: Request) => {
  await enforceCsrf(req);
  const { user } = await requireAuth();
  const body = await parseBody(req, schema);
  const client = await db();
  const id = newId();
  const nowMs = Date.now();
  await client.run(
    'INSERT INTO drawings (id, user_id, symbol, timeframe, tool, payload_json, locked, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?)',
    [id, user.id, body.symbol.toUpperCase(), body.timeframe, body.tool, JSON.stringify(body.payload), nowMs, nowMs],
  );
  return jsonOk({ drawing: { id, tool: body.tool, symbol: body.symbol.toUpperCase(), timeframe: body.timeframe, payload: body.payload } });
});
