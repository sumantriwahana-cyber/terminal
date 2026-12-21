import { z } from 'zod';
import { route, jsonOk, parseBody, rateLimit } from '@/lib/api/http';
import { getCandles, getMultiTimeframe, getQuote } from '@/lib/market/service';
import { getSymbol } from '@/lib/market/catalog';
import { isTimeframe } from '@/lib/market/timeframes';
import { buildMarketContext } from '@/lib/analysis/context';
import { generateSignal } from '@/lib/signals/engine';
import { analyzeMarket } from '@/lib/ai/analyst';
import { requireFeature } from '@/lib/auth/guard';
import { badRequest } from '@/lib/api/http';
import { db } from '@/lib/db/ready';
import { newId } from '@/lib/db/client';
import { limitsOf } from '@/lib/billing/plans';

export const runtime = 'nodejs';

const schema = z.object({
  symbol: z.string().min(1).max(24),
  timeframe: z.string().min(1).max(6),
  provider: z.enum(['rules', 'openai', 'anthropic', 'gemini', 'local']).optional(),
});

export const POST = route(async (req: Request) => {
  const wantsLlm = true;
  const { user } = await requireFeature(wantsLlm ? 'ai.rules' : 'ai.rules');
  rateLimit(`ai:${user.id}`, 30, 60_000);

  const body = await parseBody(req, schema);
  if (!isTimeframe(body.timeframe)) throw badRequest(`Unsupported timeframe ${body.timeframe}`);
  const meta = getSymbol(body.symbol);
  if (!meta) throw badRequest(`Unknown symbol ${body.symbol}`);

  const requestedProvider = body.provider ?? (process.env.AI_DEFAULT_PROVIDER as 'rules') ?? 'rules';
  if (requestedProvider !== 'rules' && !user.plan.includes('premium') && !['pro', 'premium', 'admin'].includes(user.plan)) {
    throw badRequest('LLM analysis requires the Pro plan or higher. The deterministic engine is available on every plan.');
  }

  // Daily quota from usage_events.
  const client = await db();
  const dayStart = new Date().setUTCHours(0, 0, 0, 0);
  const used = await client.get<{ c: number }>(
    "SELECT COUNT(*) AS c FROM usage_events WHERE user_id = ? AND kind = 'ai_analysis' AND created_at >= ?",
    [user.id, dayStart],
  );
  const limits = limitsOf(user.plan);
  if ((used?.c ?? 0) >= limits.aiRequestsPerDay) {
    throw badRequest(`Daily AI limit reached (${limits.aiRequestsPerDay}). It resets at 00:00 UTC.`);
  }

  const primary = await getCandles({ symbol: meta.symbol, timeframe: body.timeframe, limit: 400 });
  const quoteRes = await getQuote(meta.symbol);
  const higherTfs = (['H1', 'H4', 'D1'] as const).filter((tf) => tf !== body.timeframe);
  const higher = await getMultiTimeframe(meta.symbol, [...higherTfs], 300);

  const snapshot = {
    symbol: meta,
    timeframe: body.timeframe,
    candles: primary.candles,
    quote: quoteRes.quote,
    status: primary.status,
    source: primary.source,
    generatedAt: Date.now(),
    warnings: [...primary.warnings, ...quoteRes.warnings],
  };
  const context = buildMarketContext(
    meta.symbol,
    body.timeframe,
    primary.candles,
    Object.fromEntries(Object.entries(higher).map(([tf, res]) => [tf, res.candles])),
  );
  const signal = generateSignal({
    symbolMeta: meta,
    timeframe: body.timeframe,
    candles: primary.candles,
    context,
    dataStatus: primary.status,
    dataSource: primary.source,
  });

  const analysis = await analyzeMarket({ snapshot, context, signal, providerId: requestedProvider });

  await client.run(
    `INSERT INTO ai_analyses (id, user_id, symbol, timeframe, provider, data_label, payload_json, latency_ms, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [newId(), user.id, meta.symbol, body.timeframe, analysis.provider, analysis.dataLabel, JSON.stringify(analysis), analysis.latencyMs, Date.now()],
  );
  await client.run('INSERT INTO usage_events (id, user_id, kind, meta_json, created_at) VALUES (?, ?, ?, ?, ?)', [
    newId(), user.id, 'ai_analysis', JSON.stringify({ symbol: meta.symbol, provider: analysis.provider }), Date.now(),
  ]);

  return jsonOk({
    analysis,
    engineSignal: signal,
    data: {
      status: primary.status,
      source: primary.source,
      warnings: [...primary.warnings, ...quoteRes.warnings],
    },
  });
});
