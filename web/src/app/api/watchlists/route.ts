import { z } from 'zod';
import { route, jsonOk, parseBody, badRequest } from '@/lib/api/http';
import { requireAuth, enforceCsrf } from '@/lib/auth/guard';
import { db } from '@/lib/db/ready';
import { newId } from '@/lib/db/client';
import { limitsOf } from '@/lib/billing/plans';
import { getQuotes } from '@/lib/market/service';

export const runtime = 'nodejs';

export const GET = route(async () => {
  const { user } = await requireAuth();
  const client = await db();
  const lists = await client.all<{ id: string; name: string; sort_order: number }>(
    'SELECT id, name, sort_order FROM watchlists WHERE user_id = ? ORDER BY sort_order, created_at',
    [user.id],
  );
  const items = await client.all<{ watchlist_id: string; symbol: string; sort_order: number }>(
    'SELECT watchlist_id, symbol, sort_order FROM watchlist_items WHERE watchlist_id IN (SELECT id FROM watchlists WHERE user_id = ?) ORDER BY sort_order',
    [user.id],
  );
  const symbols = [...new Set(items.map((i) => i.symbol))];
  const quotes = symbols.length ? await getQuotes(symbols) : [];
  const quoteMap = new Map(quotes.map((q) => [q.quote.symbol, q.quote]));
  return jsonOk({
    watchlists: lists.map((l) => ({
      id: l.id,
      name: l.name,
      items: items
        .filter((i) => i.watchlist_id === l.id)
        .map((i) => ({ symbol: i.symbol, quote: quoteMap.get(i.symbol) ?? null })),
    })),
    limits: limitsOf(user.plan),
  });
});

const schema = z.object({ name: z.string().min(1).max(60) });

export const POST = route(async (req: Request) => {
  await enforceCsrf(req);
  const { user } = await requireAuth();
  const { name } = await parseBody(req, schema);
  const client = await db();
  const count = await client.get<{ c: number }>('SELECT COUNT(*) AS c FROM watchlists WHERE user_id = ?', [user.id]);
  const limits = limitsOf(user.plan);
  if ((count?.c ?? 0) >= limits.maxWatchlists) {
    throw badRequest(`Your plan allows ${limits.maxWatchlists} watchlists. Upgrade to create more.`);
  }
  const id = newId();
  await client.run('INSERT INTO watchlists (id, user_id, name, sort_order, created_at) VALUES (?, ?, ?, ?, ?)', [
    id, user.id, name, count?.c ?? 0, Date.now(),
  ]);
  return jsonOk({ watchlist: { id, name, items: [] } });
});
