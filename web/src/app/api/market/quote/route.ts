import { z } from 'zod';
import { route, jsonOk, parseQuery } from '@/lib/api/http';
import { getQuote } from '@/lib/market/service';

export const runtime = 'nodejs';
const schema = z.object({ symbol: z.string().min(1).max(24) });

export const GET = route(async (req: Request) => {
  const { symbol } = parseQuery(req, schema);
  const result = await getQuote(symbol, { fresh: true });
  return jsonOk(result);
});
