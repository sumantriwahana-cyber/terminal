import { z } from 'zod';
import { route, jsonOk, parseBody, badRequest } from '@/lib/api/http';
import { runBacktest, walkForward, monteCarlo, DEFAULT_STRATEGY } from '@/lib/backtest/engine';
import { getCandles } from '@/lib/market/service';
import { getSymbol } from '@/lib/market/catalog';
import { isTimeframe } from '@/lib/market/timeframes';
import { requireFeature } from '@/lib/auth/guard';
import { db } from '@/lib/db/ready';
import { newId } from '@/lib/db/client';
import { limitsOf } from '@/lib/billing/plans';

export const runtime = 'nodejs';

const ruleSchema = z.object({
  type: z.enum([
    'ema-cross-up', 'ema-cross-down', 'rsi-below', 'rsi-above', 'macd-cross-up', 'macd-cross-down',
    'supertrend-up', 'supertrend-down', 'price-above-ema', 'price-below-ema', 'structure-bullish', 'structure-bearish',
  ]),
  value: z.number().optional(),
});

const schema = z.object({
  mode: z.enum(['run', 'walk-forward', 'monte-carlo']).default('run'),
  symbol: z.string().min(1).max(24),
  timeframe: z.string().min(1).max(6),
  limit: z.number().min(200).max(2000).optional(),
  config: z.object({
    name: z.string().max(120).optional(),
    direction: z.enum(['long', 'short', 'both']).default(DEFAULT_STRATEGY.direction),
    entryMode: z.enum(['all', 'any']).default(DEFAULT_STRATEGY.entryMode),
    entryRules: z.array(ruleSchema).min(1).max(6),
    exitOnOppositeSignal: z.boolean().default(true),
    maxBarsInTrade: z.number().min(1).max(2000).nullable().default(null),
    stopAtrMultiple: z.number().min(0.2).max(20).default(DEFAULT_STRATEGY.stopAtrMultiple),
    targetAtrMultiple: z.number().min(0.2).max(40).default(DEFAULT_STRATEGY.targetAtrMultiple),
    trailingEnabled: z.boolean().default(true),
    trailingAtrMultiple: z.number().min(0.2).max(20).default(2),
    breakevenAtR: z.number().min(0).max(20).nullable().default(1),
    riskPercent: z.number().min(0.01).max(100).default(1),
    initialBalance: z.number().min(100).max(10_000_000).default(10000),
    spreadPoints: z.number().min(0).max(1000).default(2),
    slippagePoints: z.number().min(0).max(1000).default(0.5),
    commissionPerTrade: z.number().min(0).max(1000).default(0),
    pointSize: z.number().min(0.00000001).max(1000).default(0.00001),
  }).partial().optional(),
  walkForward: z.object({
    stops: z.array(z.number()).max(5).optional(),
    targets: z.array(z.number()).max(5).optional(),
    segments: z.number().min(2).max(6).optional(),
  }).optional(),
  monteCarloRuns: z.number().min(50).max(2000).optional(),
});

export const POST = route(async (req: Request) => {
  const feature = 'backtest.basic';
  const { user } = await requireFeature(feature);
  const body = await parseBody(req, schema);
  if (!isTimeframe(body.timeframe)) throw badRequest(`Unsupported timeframe ${body.timeframe}`);
  const meta = getSymbol(body.symbol);
  if (!meta) throw badRequest(`Unknown symbol ${body.symbol}`);

  if (body.mode !== 'run' && !['pro', 'premium', 'admin'].includes(user.plan)) {
    throw badRequest('Walk-forward and Monte Carlo analysis require the Pro plan.');
  }

  const client = await db();
  const dayStart = new Date().setUTCHours(0, 0, 0, 0);
  const used = await client.get<{ c: number }>(
    "SELECT COUNT(*) AS c FROM usage_events WHERE user_id = ? AND kind = 'backtest' AND created_at >= ?",
    [user.id, dayStart],
  );
  const limits = limitsOf(user.plan);
  if ((used?.c ?? 0) >= limits.backtestsPerDay) throw badRequest(`Daily backtest limit reached (${limits.backtestsPerDay}).`);

  const data = await getCandles({ symbol: meta.symbol, timeframe: body.timeframe, limit: body.limit ?? 1200 });
  if (data.candles.length < 120) throw badRequest('Not enough historical candles for a meaningful backtest');

  const config = { ...DEFAULT_STRATEGY, ...body.config, pointSize: body.config?.pointSize ?? meta.tickSize };
  const opts = { symbol: meta.symbol, timeframe: body.timeframe, candles: data.candles, config };

  let result = runBacktest(opts);
  let wf = null;
  let mc = null;
  if (body.mode === 'walk-forward') wf = walkForward(opts, body.walkForward ?? {});
  if (body.mode === 'monte-carlo') mc = monteCarlo(result, body.monteCarloRuns ?? 400);

  await client.run(
    `INSERT INTO backtest_runs (id, user_id, symbol, timeframe, config_json, metrics_json, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [newId(), user.id, meta.symbol, body.timeframe, JSON.stringify(config), JSON.stringify(result.metrics), Date.now()],
  );
  await client.run('INSERT INTO usage_events (id, user_id, kind, meta_json, created_at) VALUES (?, ?, ?, ?, ?)', [
    newId(), user.id, 'backtest', JSON.stringify({ symbol: meta.symbol, mode: body.mode }), Date.now(),
  ]);

  return jsonOk({
    result,
    walkForward: wf,
    monteCarlo: mc,
    data: { status: data.status, source: data.source, candles: data.candles.length, warnings: data.warnings },
    methodology: [
      'Signals are evaluated on a closed bar and executed at the next bar open.',
      'Stops are checked before targets inside the same bar (conservative fill assumption).',
      'Spread, slippage and commission are charged on every entry and exit.',
      'Position size derives from risk percent of current equity and the ATR/structure stop distance.',
      'No survivorship or look-ahead data is introduced; the same provider candles feed live and historical evaluation.',
    ],
  });
});
