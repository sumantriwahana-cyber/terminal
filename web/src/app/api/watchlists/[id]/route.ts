import { z } from 'zod';
import { route, jsonOk, parseBody, notFound, forbidden, badRequest } from '@/lib/api/http';
import { requireAuth, enforceCsrf } from '@/lib/auth/guard';
import { db } from '@/lib/db/ready';
import { newId } from '@/lib/db/client';
import { getSymbol } from '@/lib/market/catalog';
import { limitsOf } from '@/lib/billing/plans';

export const runtime = 'nodejs';

async function owned(userId: string, id: string) {
  const client = await db();
  const row = await client.get<{ id: string; user_id: string; name: string }>('SELECT * FROM watchlists WHERE id = ?', [id]);
  if (!row) throw notFound('Watchlist not found');
  if (row.user_id !== userId) throw forbidden('Not your watchlist');
  return row;
}

export const GET = route(async (_req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { user } = await requireAuth();
  const { id } = await ctx.params;
  await owned(user.id, id);
  const client = await db();
  const items = await client.all('SELECT * FROM watchlist_items WHERE watchlist_id = ? ORDER BY sort_order', [id]);
  return jsonOk({ items });
});

const actionSchema = z.object({
  action: z.enum(['add', 'remove', 'reorder']),
  symbol: z.string().max(24).optional(),
  symbols: z.array(z.string().max(24)).max(200).optional(),
});

export const POST = route(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  await enforceCsrf(req);
  const { user } = await requireAuth();
  const { id } = await ctx.params;
  await owned(user.id, id);
  const body = await parseBody(req, actionSchema);
  const client = await db();

  if (body.action === 'add') {
    if (!body.symbol) throw badRequest('symbol is required');
    const meta = getSymbol(body.symbol);
    if (!meta) throw badRequest(`Unknown symbol ${body.symbol}`);
    const count = await client.get<{ c: number }>('SELECT COUNT(*) AS c FROM watchlist_items WHERE watchlist_id = ?', [id]);
    const limits = limitsOf(user.plan);
    if ((count?.c ?? 0) >= limits.maxWatchlistSymbols) {
      throw badRequest(`Your plan stores ${limits.maxWatchlistSymbols} symbols per watchlist.`);
    }
    const exists = await client.get('SELECT id FROM watchlist_items WHERE watchlist_id = ? AND symbol = ?', [id, meta.symbol]);
    if (!exists) {
      await client.run('INSERT INTO watchlist_items (id, watchlist_id, symbol, sort_order, created_at) VALUES (?, ?, ?, ?, ?)', [
        newId(), id, meta.symbol, count?.c ?? 0, Date.now(),
      ]);
    }
  } else if (body.action === 'remove') {
    if (!body.symbol) throw badRequest('symbol is required');
    await client.run('DELETE FROM watchlist_items WHERE watchlist_id = ? AND symbol = ?', [id, body.symbol.toUpperCase()]);
  } else {
    const symbols = body.symbols ?? [];
    for (const [index, symbol] of symbols.entries()) {
      await client.run('UPDATE watchlist_items SET sort_order = ? WHERE watchlist_id = ? AND symbol = ?', [index, id, symbol.toUpperCase()]);
    }
  }

  const items = await client.all('SELECT * FROM watchlist_items WHERE watchlist_id = ? ORDER BY sort_order', [id]);
  return jsonOk({ items });
});

const patchSchema = z.object({ name: z.string().min(1).max(60) });

export const PATCH = route(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  await enforceCsrf(req);
  const { user } = await requireAuth();
  const { id } = await ctx.params;
  await owned(user.id, id);
  const { name } = await parseBody(req, patchSchema);
  const client = await db();
  await client.run('UPDATE watchlists SET name = ? WHERE id = ?', [name, id]);
  return jsonOk({ updated: true });
});

export const DELETE = route(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  await enforceCsrf(req);
  const { user } = await requireAuth();
  const { id } = await ctx.params;
  await owned(user.id, id);
  const client = await db();
  await client.run('DELETE FROM watchlist_items WHERE watchlist_id = ?', [id]);
  await client.run('DELETE FROM watchlists WHERE id = ?', [id]);
  return jsonOk({ deleted: id });
});
