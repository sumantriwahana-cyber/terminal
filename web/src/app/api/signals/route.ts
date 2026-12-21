import { z } from 'zod';
import { route, jsonOk, parseQuery } from '@/lib/api/http';
import { getCandles, getMultiTimeframe } from '@/lib/market/service';
import { buildMarketContext } from '@/lib/analysis/context';
import { generateSignal } from '@/lib/signals/engine';
import { getSymbol } from '@/lib/market/catalog';
import { badRequest } from '@/lib/api/http';
import { isTimeframe } from '@/lib/market/timeframes';
import { db } from '@/lib/db/ready';
import { newId } from '@/lib/db/client';

export const runtime = 'nodejs';

const schema = z.object({
  symbol: z.string().min(1).max(24),
  timeframe: z.string().min(1).max(6),
  mtf: z.string().optional(),
  minConfluence: z.string().optional(),
  save: z.string().optional(),
});

export const GET = route(async (req: Request) => {
  const q = parseQuery(req, schema);
  if (!isTimeframe(q.timeframe)) throw badRequest(`Unsupported timeframe ${q.timeframe}`);
  const meta = getSymbol(q.symbol);
  if (!meta) throw badRequest(`Unknown symbol ${q.symbol}`);

  const primary = await getCandles({ symbol: meta.symbol, timeframe: q.timeframe, limit: 400 });
  const higherTfs = (q.mtf ?? 'H1,H4,D1').split(',').filter(isTimeframe).filter((tf) => tf !== q.timeframe).slice(0, 3);
  const higher = higherTfs.length ? await getMultiTimeframe(meta.symbol, higherTfs, 300) : {};

  const candles = primary.candles;
  const context = buildMarketContext(
    meta.symbol,
    q.timeframe,
    candles,
    Object.fromEntries(Object.entries(higher).map(([tf, res]) => [tf, res.candles])),
  );
  const signal = generateSignal({
    symbolMeta: meta,
    timeframe: q.timeframe,
    candles,
    context,
    dataStatus: primary.status,
    dataSource: primary.source,
    closedCandleConfirmed: true,
    config: q.minConfluence ? { minimumConfluence: Number(q.minConfluence) } : undefined,
  });

  if (q.save === '1') {
    const client = await db();
    await client.run(
      `INSERT INTO signal_history (id, user_id, symbol, timeframe, action, score, confidence, payload_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [newId(), null, meta.symbol, q.timeframe, signal.action, signal.score, signal.confidence, JSON.stringify(signal), Date.now()],
    );
  }

  return jsonOk({
    signal,
    context: {
      trend: context.trend,
      momentum: context.momentum,
      volatility: context.volatility,
      structure: { bias: context.structure.bias, bos: context.structure.bos, choch: context.structure.choch },
      levels: context.levels,
      volume: context.volume,
      higher: context.higher,
    },
    data: {
      status: primary.status,
      source: primary.source,
      candles: candles.length,
      warnings: primary.warnings,
      closedCandleConfirmed: true,
    },
  });
});
