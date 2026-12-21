import { z } from 'zod';
import { route, jsonOk, parseQuery } from '@/lib/api/http';
import { getQuotes } from '@/lib/market/service';

export const runtime = 'nodejs';
const schema = z.object({ symbols: z.string().min(1).max(600) });

export const GET = route(async (req: Request) => {
  const { symbols } = parseQuery(req, schema);
  const list = symbols.split(',').map((s) => s.trim()).filter(Boolean).slice(0, 40);
  const quotes = await getQuotes(list);
  return jsonOk({ quotes });
});
