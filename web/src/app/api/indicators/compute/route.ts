import { z } from 'zod';
import { route, jsonOk, parseBody, badRequest } from '@/lib/api/http';
import { computeMany } from '@/lib/indicators/registry';
import { getCandles } from '@/lib/market/service';
import { isTimeframe } from '@/lib/market/timeframes';

export const runtime = 'nodejs';

const schema = z.object({
  symbol: z.string().min(1).max(24),
  timeframe: z.string().min(1).max(6),
  limit: z.number().min(50).max(2000).optional(),
  indicators: z.array(z.object({ id: z.string(), params: z.record(z.union([z.number(), z.string(), z.boolean()])).optional() })).min(1).max(20),
});

export const POST = route(async (req: Request) => {
  const body = await parseBody(req, schema);
  if (!isTimeframe(body.timeframe)) throw badRequest(`Unsupported timeframe ${body.timeframe}`);
  const data = await getCandles({ symbol: body.symbol, timeframe: body.timeframe, limit: body.limit ?? 500 });
  const results = computeMany(body.indicators, data.candles, { symbol: body.symbol, timeframe: body.timeframe });
  return jsonOk({
    symbol: body.symbol.toUpperCase(),
    timeframe: body.timeframe,
    status: data.status,
    source: data.source,
    results: results.map((r) => ({
      key: r.key,
      id: r.def?.id ?? null,
      name: r.def?.name ?? null,
      error: r.error ?? null,
      series: r.output.series.map((s) => ({ id: s.id, label: s.label, color: s.color, pane: s.pane, style: s.style })),
      levels: r.output.levels ?? [],
      values: r.output.values ?? {},
      notes: r.output.notes ?? [],
    })),
  });
});
