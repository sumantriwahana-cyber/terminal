import type { Candle, DataStatus, MarketDataProviderId, Timeframe } from '@/types/market';
import { buildMarketContext, type MarketContext } from '../analysis/context';
import { generateSignal, type SignalResult } from '../signals/engine';
import { ema, lastNumber, rsiSafeSafe } from './helpers';
import { supertrend } from '../indicators/trend';

export type ScanRuleId =
  | 'ema-cross'
  | 'rsi-oversold'
  | 'rsi-overbought'
  | 'macd-cross'
  | 'adx-trend'
  | 'atr-expansion'
  | 'bb-breakout'
  | 'supertrend-direction'
  | 'price-breakout'
  | 'support-break'
  | 'resistance-break'
  | 'trend-reversal'
  | 'momentum-increase'
  | 'volume-spike'
  | 'divergence'
  | 'structure-shift';

export type RuleDirection = 'bullish' | 'bearish' | 'neutral';

export interface ScanRuleDef {
  id: ScanRuleId;
  label: string;
  description: string;
  evaluate: (ctx: MarketContext, candles: Candle[]) => { direction: RuleDirection; detail: string } | null;
}

function emaCross(candles: Candle[], fastPeriod = 20, slowPeriod = 50): 'bullish' | 'bearish' | null {
  const closes = candles.map((c) => c.close);
  const fast = ema(closes, fastPeriod);
  const slow = ema(closes, slowPeriod);
  const n = closes.length;
  if (n < 2) return null;
  const f1 = fast[n - 1];
  const f0 = fast[n - 2];
  const s1 = slow[n - 1];
  const s0 = slow[n - 2];
  if ([f1, f0, s1, s0].some((v) => v === null)) return null;
  const now = (f1 as number) - (s1 as number);
  const before = (f0 as number) - (s0 as number);
  if (before <= 0 && now > 0) return 'bullish';
  if (before >= 0 && now < 0) return 'bearish';
  return null;
}

export const SCAN_RULES: ScanRuleDef[] = [
  {
    id: 'ema-cross',
    label: 'EMA 20/50 cross',
    description: 'Fast EMA crosses the slow EMA on the latest closed bar.',
    evaluate: (_ctx, candles) => {
      const cross = emaCross(candles, 20, 50);
      if (!cross) return null;
      return { direction: cross, detail: `EMA20 crossed ${cross === 'bullish' ? 'above' : 'below'} EMA50` };
    },
  },
  {
    id: 'rsi-oversold',
    label: 'RSI oversold',
    description: 'RSI(14) below 30.',
    evaluate: (ctx) => {
      const rsi = ctx.momentum.rsi;
      if (rsi === null || rsi >= 30) return null;
      return { direction: 'bullish', detail: `RSI ${rsi.toFixed(1)} < 30` };
    },
  },
  {
    id: 'rsi-overbought',
    label: 'RSI overbought',
    description: 'RSI(14) above 70.',
    evaluate: (ctx) => {
      const rsi = ctx.momentum.rsi;
      if (rsi === null || rsi <= 70) return null;
      return { direction: 'bearish', detail: `RSI ${rsi.toFixed(1)} > 70` };
    },
  },
  {
    id: 'macd-cross',
    label: 'MACD cross',
    description: 'MACD line crosses its signal line.',
    evaluate: (ctx) => {
      const { macd, macdSignal, macdHistogram } = ctx.momentum;
      if (macd === null || macdSignal === null || macdHistogram === null) return null;
      const before = macd - macdSignal - macdHistogram;
      if (before <= 0 && macd > macdSignal) return { direction: 'bullish', detail: 'MACD crossed above signal' };
      if (before >= 0 && macd < macdSignal) return { direction: 'bearish', detail: 'MACD crossed below signal' };
      return null;
    },
  },
  {
    id: 'adx-trend',
    label: 'ADX trending',
    description: 'ADX above 25 with directional bias from +DI / −DI.',
    evaluate: (ctx) => {
      const { adx, plusDI, minusDI } = ctx.adx;
      if (adx === null || adx < 25 || plusDI === null || minusDI === null) return null;
      return {
        direction: plusDI > minusDI ? 'bullish' : 'bearish',
        detail: `ADX ${adx.toFixed(1)} (${plusDI > minusDI ? '+DI' : '−DI'} dominant)`,
      };
    },
  },
  {
    id: 'atr-expansion',
    label: 'ATR expansion',
    description: 'Current ATR more than 5% above its value 5 bars ago.',
    evaluate: (ctx) => {
      if (!ctx.volatility.atrExpanding) return null;
      return {
        direction: ctx.trend.classification > 0 ? 'bullish' : ctx.trend.classification < 0 ? 'bearish' : 'neutral',
        detail: `ATR expanded to ${ctx.volatility.atr?.toFixed(4)} (${ctx.volatility.atrPercent?.toFixed(2)}% of price)`,
      };
    },
  },
  {
    id: 'bb-breakout',
    label: 'Bollinger breakout',
    description: 'Close outside the 20-period Bollinger band.',
    evaluate: (ctx) => {
      const { bbUpper, bbLower } = ctx.volatility;
      if (bbUpper === null || bbLower === null) return null;
      if (ctx.lastClose > bbUpper) return { direction: 'bullish', detail: `Close ${ctx.lastClose} above upper band ${bbUpper.toFixed(4)}` };
      if (ctx.lastClose < bbLower) return { direction: 'bearish', detail: `Close ${ctx.lastClose} below lower band ${bbLower.toFixed(4)}` };
      return null;
    },
  },
  {
    id: 'supertrend-direction',
    label: 'Supertrend direction',
    description: 'Supertrend flipped on the latest bar.',
    evaluate: (_ctx, candles) => {
      if (candles.length < 3) return null;
      const closes = candles.map((c) => c.close);
      void closes;
      // Recompute the last two directions cheaply through the shared helper.
      const st = supertrend(candles, 10, 3);
      const n = candles.length;
      const last = st.direction[n - 1];
      const prev = st.direction[n - 2];
      if (last === null || prev === null || last === prev) return null;
      return { direction: last === 1 ? 'bullish' : 'bearish', detail: `Supertrend flipped ${last === 1 ? 'bullish' : 'bearish'}` };
    },
  },
  {
    id: 'price-breakout',
    label: 'Price breakout',
    description: 'Close beyond the highest high / lowest low of the last 20 bars.',
    evaluate: (_ctx, candles) => {
      if (candles.length < 22) return null;
      const window = candles.slice(-21, -1);
      const hi = Math.max(...window.map((c) => c.high));
      const lo = Math.min(...window.map((c) => c.low));
      const close = candles[candles.length - 1].close;
      if (close > hi) return { direction: 'bullish', detail: `Close broke 20-bar high ${hi}` };
      if (close < lo) return { direction: 'bearish', detail: `Close broke 20-bar low ${lo}` };
      return null;
    },
  },
  {
    id: 'support-break',
    label: 'Support break',
    description: 'Close below the nearest clustered support.',
    evaluate: (ctx) => {
      if (ctx.levels.nearestSupport === null) return null;
      if (ctx.lastClose < ctx.levels.nearestSupport) {
        return { direction: 'bearish', detail: `Close ${ctx.lastClose} under support ${ctx.levels.nearestSupport.toFixed(4)}` };
      }
      return null;
    },
  },
  {
    id: 'resistance-break',
    label: 'Resistance break',
    description: 'Close above the nearest clustered resistance.',
    evaluate: (ctx) => {
      if (ctx.levels.nearestResistance === null) return null;
      if (ctx.lastClose > ctx.levels.nearestResistance) {
        return { direction: 'bullish', detail: `Close ${ctx.lastClose} above resistance ${ctx.levels.nearestResistance.toFixed(4)}` };
      }
      return null;
    },
  },
  {
    id: 'trend-reversal',
    label: 'Trend reversal',
    description: 'EMA stack changed direction between the last two bars.',
    evaluate: (_ctx, candles) => {
      if (candles.length < 6) return null;
      const closes = candles.map((c) => c.close);
      const e20 = ema(closes, 20);
      const e50 = ema(closes, 50);
      const n = closes.length;
      const diffNow = (e20[n - 1] ?? 0) - (e50[n - 1] ?? 0);
      const diffPrev = (e20[n - 4] ?? 0) - (e50[n - 4] ?? 0);
      if (diffPrev <= 0 && diffNow > 0) return { direction: 'bullish', detail: 'EMA20/50 spread turned positive' };
      if (diffPrev >= 0 && diffNow < 0) return { direction: 'bearish', detail: 'EMA20/50 spread turned negative' };
      return null;
    },
  },
  {
    id: 'momentum-increase',
    label: 'Momentum increase',
    description: 'RSI and MACD histogram both rising.',
    evaluate: (ctx) => {
      const { rsi, macdHistogram, macdHistogramPrev } = ctx.momentum;
      if (rsi === null || macdHistogram === null || macdHistogramPrev === null) return null;
      if (macdHistogram > macdHistogramPrev && rsi > 52) return { direction: 'bullish', detail: 'RSI and MACD histogram rising' };
      if (macdHistogram < macdHistogramPrev && rsi < 48) return { direction: 'bearish', detail: 'RSI and MACD histogram falling' };
      return null;
    },
  },
  {
    id: 'volume-spike',
    label: 'Volume spike',
    description: 'Latest volume above 1.8× the 20-bar average.',
    evaluate: (ctx) => {
      const rel = ctx.volume.relative;
      if (rel === null || rel < 1.8) return null;
      return {
        direction: ctx.lastClose >= (ctx.trend.ema20 ?? ctx.lastClose) ? 'bullish' : 'bearish',
        detail: `Volume ${(rel * 100).toFixed(0)}% of average`,
      };
    },
  },
  {
    id: 'divergence',
    label: 'RSI divergence',
    description: 'Price and RSI disagree over the last 20 bars.',
    evaluate: (_ctx, candles) => {
      if (candles.length < 25) return null;
      const window = candles.slice(-20);
      const closes = candles.map((c) => c.close);
      const rsi = rsiSafeSafe(closes, 14);
      const idx = candles.length - 20;
      const rsiThen = rsi[idx];
      const rsiNow = lastNumber(rsi);
      if (rsiThen === null || rsiNow === null) return null;
      const priceThen = window[0].close;
      const priceNow = window[window.length - 1].close;
      if (priceNow > priceThen && rsiNow < rsiThen - 3) return { direction: 'bearish', detail: 'Bearish divergence: price higher, RSI lower' };
      if (priceNow < priceThen && rsiNow > rsiThen + 3) return { direction: 'bullish', detail: 'Bullish divergence: price lower, RSI higher' };
      return null;
    },
  },
  {
    id: 'structure-shift',
    label: 'Market structure shift',
    description: 'Change of character detected on the last swings.',
    evaluate: (ctx) => {
      if (ctx.structure.choch) {
        return {
          direction: ctx.structure.choch === 'bullish' ? 'bullish' : 'bearish',
          detail: `CHoCH ${ctx.structure.choch}`,
        };
      }
      return null;
    },
  },
];

const RULE_MAP = new Map(SCAN_RULES.map((r) => [r.id, r]));

export interface ScanRow {
  symbol: string;
  timeframe: Timeframe;
  direction: 'bullish' | 'bearish' | 'neutral';
  signals: Array<{ id: ScanRuleId; label: string; direction: RuleDirection; detail: string }>;
  action: SignalResult['action'];
  confidence: number;
  score: number;
  price: number;
  atr: number | null;
  atrPercent: number | null;
  trend: string;
  rsi: number | null;
  changePercent: number | null;
  signalTime: number;
  dataStatus: DataStatus;
  dataSource: MarketDataProviderId;
}

export interface ScanRequest {
  symbol: string;
  timeframe: Timeframe;
  candles: Candle[];
  higherTimeframes?: Record<string, Candle[]>;
  rules: ScanRuleId[];
  dataStatus: DataStatus;
  dataSource: MarketDataProviderId;
  minimumConfluence?: number;
  previousClose?: number | null;
}

function directionFromHits(hits: Array<{ direction: RuleDirection }>): 'bullish' | 'bearish' | 'neutral' {
  const bull = hits.filter((h) => h.direction === 'bullish').length;
  const bear = hits.filter((h) => h.direction === 'bearish').length;
  if (bull === bear) return 'neutral';
  return bull > bear ? 'bullish' : 'bearish';
}

export function scanSymbol(req: ScanRequest): { row: ScanRow; signal: SignalResult; matched: boolean } {
  const ctx = buildMarketContext(req.symbol, req.timeframe, req.candles, req.higherTimeframes ?? {});
  const hits: ScanRow['signals'] = [];
  for (const ruleId of req.rules) {
    const rule = RULE_MAP.get(ruleId);
    if (!rule) continue;
    try {
      const result = rule.evaluate(ctx, req.candles);
      if (result) hits.push({ id: rule.id, label: rule.label, direction: result.direction, detail: result.detail });
    } catch {
      // A single failing rule must not abort the scan of other rules.
    }
  }
  const signal = generateSignal({
    symbolMeta: {
      symbol: req.symbol,
      name: req.symbol,
      description: req.symbol,
      assetClass: 'forex',
      exchange: '',
      currency: 'USD',
      digits: 5,
      tickSize: 0.00001,
      contractSize: 100000,
      spreadTicks: 10,
      session: '',
      sessionsUtc: [],
      tradesWeekend: true,
      providerSymbols: {},
      basePrice: req.candles[req.candles.length - 1]?.close ?? 0,
      dailyVolatility: 0.01,
      baseVolume: 0,
    },
    timeframe: req.timeframe,
    candles: req.candles,
    context: ctx,
    dataStatus: req.dataStatus,
    dataSource: req.dataSource,
    config: req.minimumConfluence ? { minimumConfluence: req.minimumConfluence } : undefined,
  });

  const previousClose = req.previousClose ?? req.candles[req.candles.length - 2]?.close ?? null;
  const row: ScanRow = {
    symbol: req.symbol,
    timeframe: req.timeframe,
    direction: hits.length ? directionFromHits(hits) : signal.action === 'HOLD' ? 'neutral' : signal.score > 0 ? 'bullish' : 'bearish',
    signals: hits,
    action: signal.action,
    confidence: signal.confidence,
    score: signal.score,
    price: ctx.lastClose,
    atr: signal.components.length ? ctx.volatility.atr : null,
    atrPercent: ctx.volatility.atrPercent,
    trend: ctx.trend.label,
    rsi: ctx.momentum.rsi,
    changePercent: previousClose ? ((ctx.lastClose - previousClose) / previousClose) * 100 : null,
    signalTime: Date.now(),
    dataStatus: req.dataStatus,
    dataSource: req.dataSource,
  };
  return { row, signal, matched: hits.length > 0 };
}

export function scannerRuleCatalog() {
  return SCAN_RULES.map((r) => ({ id: r.id, label: r.label, description: r.description }));
}
