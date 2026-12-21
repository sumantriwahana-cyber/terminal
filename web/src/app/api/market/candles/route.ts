import { z } from 'zod';
import { route, jsonOk, parseQuery } from '@/lib/api/http';
import { getCandles, getMultiTimeframe, MarketDataError } from '@/lib/market/service';
import { isTimeframe, TIMEFRAMES } from '@/lib/market/timeframes';
import { badRequest } from '@/lib/api/http';

export const runtime = 'nodejs';

const schema = z.object({
  symbol: z.string().min(1).max(24),
  timeframe: z.string().min(1).max(6),
  limit: z.string().optional(),
  fresh: z.string().optional(),
  mtf: z.string().optional(),
});

export const GET = route(async (req: Request) => {
  const q = parseQuery(req, schema);
  if (!isTimeframe(q.timeframe)) {
    throw badRequest(`Unknown timeframe "${q.timeframe}". Supported: ${TIMEFRAMES.map((t) => t.id).join(', ')}`);
  }
  const limit = Math.max(10, Math.min(2000, Number(q.limit ?? 500) || 500));
  try {
    if (q.mtf) {
      const timeframes = q.mtf.split(',').filter(isTimeframe).slice(0, 6);
      const result = await getMultiTimeframe(q.symbol, timeframes, limit);
      return jsonOk({ symbol: q.symbol.toUpperCase(), series: result });
    }
    const result = await getCandles({
      symbol: q.symbol,
      timeframe: q.timeframe,
      limit,
      fresh: q.fresh === '1',
    });
    return jsonOk(result);
  } catch (err) {
    if (err instanceof MarketDataError) {
      return jsonOk({ error: err.message, code: err.code }, { status: err.status });
    }
    throw err;
  }
});
