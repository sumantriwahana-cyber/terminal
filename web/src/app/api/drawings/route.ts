import { z } from 'zod';
import { route, jsonOk, parseBody, parseQuery } from '@/lib/api/http';
import { requireAuth, enforceCsrf } from '@/lib/auth/guard';
import { db } from '@/lib/db/ready';
import { newId } from '@/lib/db/client';

export const runtime = 'nodejs';

/**
 * Drawings are stored as one row per shape, keyed by symbol + timeframe, with the
 * geometry kept in `payload_json`. The terminal replaces the whole set for a
 * symbol/timeframe on every edit, so POST is a bulk upsert of that set — this keeps
 * client-side undo/clear semantics simple and avoids orphan rows.
 */
const querySchema = z.object({ symbol: z.string().max(24), timeframe: z.string().max(6).optional() });

interface DrawingRow {
  id: string;
  symbol: string;
  timeframe: string;
  tool: string;
  payload_json: string;
  locked: number;
  created_at: number;
  updated_at: number;
}

const TOOLS = [
  'cursor', 'crosshair', 'trend-line', 'ray', 'horizontal', 'vertical', 'rectangle',
  'fib-retracement', 'measure', 'long-position', 'short-position', 'text',
] as const;

const shapeSchema = z.object({
  id: z.string().min(1).max(64),
  tool: z.enum(TOOLS),
  points: z.array(z.object({ time: z.number(), price: z.number() })).max(8),
  color: z.string().max(32).optional(),
  label: z.string().max(200).optional(),
  payload: z.record(z.unknown()).optional(),
});

function toShape(row: DrawingRow) {
  let payload: { points?: Array<{ time: number; price: number }>; color?: string; label?: string } = {};
  try {
    payload = JSON.parse(row.payload_json) as typeof payload;
  } catch {
    payload = {};
  }
  return {
    id: row.id,
    tool: row.tool,
    points: Array.isArray(payload.points) ? payload.points : [],
    color: payload.color ?? '#22d3ee',
    label: payload.label,
    locked: Boolean(row.locked),
    symbol: row.symbol,
    timeframe: row.timeframe,
    createdAt: Number(row.created_at),
  };
}

export const GET = route(async (req: Request) => {
  const { user } = await requireAuth();
  const { symbol, timeframe } = parseQuery(req, querySchema);
  const client = await db();
  const rows = timeframe
    ? await client.all<DrawingRow>(
        'SELECT * FROM drawings WHERE user_id = ? AND symbol = ? AND timeframe = ? ORDER BY created_at',
        [user.id, symbol.toUpperCase(), timeframe],
      )
    : await client.all<DrawingRow>(
        'SELECT * FROM drawings WHERE user_id = ? AND symbol = ? ORDER BY created_at',
        [user.id, symbol.toUpperCase()],
      );
  return jsonOk({ drawings: rows.map(toShape), symbol: symbol.toUpperCase(), timeframe: timeframe ?? null });
});

const bulkSchema = z.object({
  symbol: z.string().min(1).max(24),
  timeframe: z.string().min(1).max(6),
  drawings: z.array(shapeSchema).max(400),
});

export const POST = route(async (req: Request) => {
  await enforceCsrf(req);
  const { user } = await requireAuth();
  const body = await parseBody(req, bulkSchema);
  const client = await db();
  const symbol = body.symbol.toUpperCase();
  const nowMs = Date.now();

  await client.run('DELETE FROM drawings WHERE user_id = ? AND symbol = ? AND timeframe = ?', [user.id, symbol, body.timeframe]);
  for (const shape of body.drawings) {
    await client.run(
      'INSERT INTO drawings (id, user_id, symbol, timeframe, tool, payload_json, locked, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?)',
      [
        newId(),
        user.id,
        symbol,
        body.timeframe,
        shape.tool,
        JSON.stringify({ points: shape.points, color: shape.color ?? '#22d3ee', label: shape.label, payload: shape.payload, clientId: shape.id }),
        nowMs,
        nowMs,
      ],
    );
  }

  const rows = await client.all<DrawingRow>(
    'SELECT * FROM drawings WHERE user_id = ? AND symbol = ? AND timeframe = ? ORDER BY created_at',
    [user.id, symbol, body.timeframe],
  );
  return jsonOk({ saved: rows.length, drawings: rows.map(toShape) });
});
