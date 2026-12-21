import type { Candle, DataStatus, MarketDataProviderId, SymbolMeta, Timeframe } from '@/types/market';
import type { MarketContext } from '../analysis/context';

/**
 * Explainable confluence signal engine.
 *
 * Rules are mechanical and auditable: every component contributes a score in
 * [−1, +1] multiplied by a fixed weight. Nothing here is a probability claim —
 * the "confidence" value is a *confluence score* (0–100) that describes how
 * many independent factors agree, not the chance of profit.
 */

export type SignalAction = 'STRONG_BUY' | 'BUY' | 'HOLD' | 'SELL' | 'STRONG_SELL';

export interface ConfluenceComponent {
  id: string;
  label: string;
  /** −1 … +1 */
  score: number;
  weight: number;
  explanation: string;
  group: 'trend' | 'momentum' | 'structure' | 'volatility' | 'volume' | 'levels' | 'higher-timeframe';
}

export interface TradeSetup {
  direction: 'long' | 'short' | 'none';
  entryLow: number | null;
  entryHigh: number | null;
  entryReference: number | null;
  stopLoss: number | null;
  targets: Array<{ label: string; price: number; rMultiple: number }>;
  riskReward: number | null;
  invalidation: string | null;
}

export interface SignalResult {
  symbol: string;
  timeframe: Timeframe;
  action: SignalAction;
  /** −100 … +100 weighted confluence. */
  score: number;
  /** 0–100 confluence strength (NOT a probability of profit). */
  confidence: number;
  components: ConfluenceComponent[];
  supporting: string[];
  contradicting: string[];
  setup: TradeSetup;
  marketConditions: {
    trend: string;
    momentum: string;
    volatility: string;
    structure: string;
    session: string;
  };
  reasoning: string[];
  /** Unix seconds (UTC). */
  generatedAt: number;
  /** Open time of the newest candle used, unix seconds. */
  signalTime: number;
  expiresAt: number;
  /** Bars until expiry, expressed in the signal timeframe. */
  expiryBars: number;
  dataStatus: DataStatus;
  dataSource: MarketDataProviderId;
  /** True when built from closed candles only (no intrabar repainting). */
  closedCandleConfirmed: boolean;
  repaintRisk: 'none' | 'low' | 'medium';
  disclaimer: string;
  minimumConfluence: number;
}

export interface SignalEngineConfig {
  minimumConfluence: number;
  atrStopMultiple: number;
  riskRewardTargets: number[];
  useHigherTimeframe: boolean;
}

export const DEFAULT_SIGNAL_CONFIG: SignalEngineConfig = {
  minimumConfluence: 25,
  atrStopMultiple: 1.6,
  riskRewardTargets: [1, 2, 3],
  useHigherTimeframe: true,
};

const WEIGHTS = {
  trendAlignment: 20,
  emaSlope: 8,
  supertrend: 12,
  macd: 12,
  rsi: 10,
  adx: 8,
  structure: 12,
  levels: 8,
  volume: 8,
  higherTimeframe: 14,
} as const;

function clampScore(v: number): number {
  return Math.max(-1, Math.min(1, v));
}

function component(
  id: keyof typeof WEIGHTS,
  label: string,
  score: number,
  explanation: string,
  group: ConfluenceComponent['group'],
): ConfluenceComponent {
  return { id, label, score: clampScore(score), weight: WEIGHTS[id], explanation, group };
}

export function evaluateConfluence(
  ctx: MarketContext,
  config: SignalEngineConfig = DEFAULT_SIGNAL_CONFIG,
): ConfluenceComponent[] {
  const components: ConfluenceComponent[] = [];
  const { trend, momentum, volatility, structure, levels, volume, adx, supertrend } = ctx;

  // 1. EMA trend alignment.
  const stackScore = trend.emaStackBullish ? 1 : trend.emaStackBearish ? -1 : trend.classification / 2;
  components.push(
    component(
      'trendAlignment',
      'EMA trend alignment',
      stackScore,
      trend.emaStackBullish
        ? 'EMA20 > EMA50 > EMA200 — aligned uptrend.'
        : trend.emaStackBearish
          ? 'EMA20 < EMA50 < EMA200 — aligned downtrend.'
          : 'EMAs are not fully aligned; trend is mixed.',
      'trend',
    ),
  );

  // 2. EMA slope.
  const slope = trend.slopeAtr ?? 0;
  components.push(
    component(
      'emaSlope',
      'EMA20 slope (ATR-normalised)',
      clampScore(slope * 2),
      `EMA20 slope is ${slope >= 0 ? 'positive' : 'negative'} at ${(slope * 100).toFixed(1)}% of ATR per bar.`,
      'trend',
    ),
  );

  // 3. Supertrend.
  components.push(
    component(
      'supertrend',
      'Supertrend direction',
      supertrend.direction,
      supertrend.direction === 1
        ? 'Supertrend is bullish (price above the ATR band).'
        : supertrend.direction === -1
          ? 'Supertrend is bearish (price below the ATR band).'
          : 'Supertrend has not initialised yet.',
      'trend',
    ),
  );

  // 4. MACD.
  const hist = momentum.macdHistogram;
  const histPrev = momentum.macdHistogramPrev;
  let macdScore = 0;
  let macdText = 'MACD is flat.';
  if (hist !== null && momentum.macd !== null && momentum.macdSignal !== null) {
    const cross = momentum.macd - momentum.macdSignal;
    macdScore = clampScore(Math.sign(cross) * 0.6 + Math.sign(hist - (histPrev ?? hist)) * 0.4);
    macdText = `MACD ${momentum.macd.toFixed(4)} vs signal ${momentum.macdSignal.toFixed(4)}; histogram ${
      hist >= 0 ? 'positive' : 'negative'
    } and ${histPrev !== null && hist > histPrev ? 'rising' : 'falling'}.`;
  }
  components.push(component('macd', 'MACD confirmation', macdScore, macdText, 'momentum'));

  // 5. RSI.
  const rsi = momentum.rsi;
  let rsiScore = 0;
  let rsiText = 'RSI unavailable.';
  if (rsi !== null) {
    if (rsi >= 70) { rsiScore = -0.4; rsiText = `RSI ${rsi.toFixed(1)} — overbought, chase risk.`; }
    else if (rsi <= 30) { rsiScore = 0.4; rsiText = `RSI ${rsi.toFixed(1)} — oversold, bounce potential.`; }
    else { rsiScore = clampScore((rsi - 50) / 25); rsiText = `RSI ${rsi.toFixed(1)} — ${rsi > 50 ? 'bullish' : 'bearish'} momentum without exhaustion.`; }
  }
  components.push(component('rsi', 'RSI momentum', rsiScore * 0.8, rsiText, 'momentum'));

  // 6. ADX strength (acts as a conviction gate).
  const adxValue = adx.adx;
  let adxScore = 0;
  let adxText = 'ADX unavailable.';
  if (adxValue !== null) {
    const directional = (adx.plusDI ?? 0) > (adx.minusDI ?? 0) ? 1 : -1;
    adxScore = adxValue >= 25 ? directional : adxValue < 18 ? 0 : directional * 0.4;
    adxText = `ADX ${adxValue.toFixed(1)} with +DI ${(adx.plusDI ?? 0).toFixed(1)} / −DI ${(adx.minusDI ?? 0).toFixed(1)} — ${
      adxValue >= 25 ? 'trending' : adxValue < 18 ? 'ranging' : 'transitional'
    }.`;
  }
  components.push(component('adx', 'ADX trend strength', adxScore, adxText, 'trend'));

  // 7. Market structure.
  let structureScore = structure.bias * 0.7;
  let structureText = 'No clear swing structure.';
  if (structure.choch) {
    structureScore = structure.choch === 'bullish' ? 1 : -1;
    structureText = `Change of character (${structure.choch}) — structure flipped.`;
  } else if (structure.bos) {
    structureScore = structure.bos === 'bullish' ? 0.8 : -0.8;
    structureText = `Break of structure (${structure.bos}).`;
  } else if (structure.bias !== 0) {
    structureText = structure.bias === 1 ? 'Higher highs and higher lows.' : 'Lower highs and lower lows.';
  }
  components.push(component('structure', 'Market structure (BOS/CHoCH)', structureScore, structureText, 'structure'));

  // 8. Distance to support/resistance.
  const price = ctx.lastClose;
  const atrValue = volatility.atr ?? price * 0.002;
  let levelScore = 0;
  let levelText = 'No clustered S/R levels nearby.';
  if (levels.nearestSupport !== null || levels.nearestResistance !== null) {
    const dSupport = levels.nearestSupport !== null ? (price - levels.nearestSupport) / atrValue : Infinity;
    const dResist = levels.nearestResistance !== null ? (levels.nearestResistance - price) / atrValue : Infinity;
    if (dSupport < 0.5 && dSupport < dResist) { levelScore = 0.7; levelText = 'Price is sitting on clustered support.'; }
    else if (dResist < 0.5 && dResist < dSupport) { levelScore = -0.7; levelText = 'Price is pressing into clustered resistance.'; }
    else {
      levelScore = clampScore((dResist - dSupport) / 6);
      levelText = `Support ${dSupport === Infinity ? 'n/a' : `${dSupport.toFixed(1)}×ATR`} below, resistance ${
        dResist === Infinity ? 'n/a' : `${dResist.toFixed(1)}×ATR`
      } above.`;
    }
  }
  components.push(component('levels', 'Support / resistance proximity', levelScore, levelText, 'levels'));

  // 9. Volume confirmation.
  const rel = volume.relative ?? 1;
  const obvSlope = volume.obvSlope ?? 0;
  const priceDir = Math.sign(ctx.lastClose - (ctx.trend.ema20 ?? ctx.lastClose)) || 0;
  const volumeScore = clampScore((rel - 1) * 0.5 + Math.sign(obvSlope) * 0.5 * (priceDir || 1));
  components.push(
    component(
      'volume',
      'Volume / OBV confirmation',
      volumeScore,
      `Volume is ${(rel * 100).toFixed(0)}% of the 20-bar average; OBV 10-bar slope is ${
        obvSlope >= 0 ? 'positive' : 'negative'
      }.`,
      'volume',
    ),
  );

  // 10. Higher timeframe alignment.
  let htfScore = 0;
  let htfText = 'No higher timeframe context supplied.';
  if (config.useHigherTimeframe && Object.keys(ctx.higher).length) {
    const values = Object.values(ctx.higher).map((h) => h.trend.classification / 2);
    htfScore = clampScore(values.reduce((a, b) => a + b, 0) / values.length);
    const labels = Object.entries(ctx.higher)
      .map(([tf, h]) => `${tf}: ${h.trend.label}`)
      .join(', ');
    htfText = `Higher timeframe alignment — ${labels}.`;
  }
  components.push(component('higherTimeframe', 'Multi-timeframe alignment', htfScore, htfText, 'higher-timeframe'));

  return components;
}

export function scoreToAction(score: number, minimumConfluence: number): SignalAction {
  if (score >= 60) return 'STRONG_BUY';
  if (score >= minimumConfluence) return 'BUY';
  if (score <= -60) return 'STRONG_SELL';
  if (score <= -minimumConfluence) return 'SELL';
  return 'HOLD';
}

function buildSetup(
  ctx: MarketContext,
  direction: 'long' | 'short' | 'none',
  config: SignalEngineConfig,
): TradeSetup {
  if (direction === 'none') {
    return {
      direction: 'none',
      entryLow: null,
      entryHigh: null,
      entryReference: null,
      stopLoss: null,
      targets: [],
      riskReward: null,
      invalidation: null,
    };
  }
  const price = ctx.lastClose;
  const atrValue = ctx.volatility.atr ?? price * 0.002;
  const sign = direction === 'long' ? 1 : -1;

  // Stop candidates: structure swing first, ATR fallback — take the tighter of
  // structure/ATR*multiple but never closer than half an ATR.
  const structural = direction === 'long' ? ctx.structure.lastSwingLow : ctx.structure.lastSwingHigh;
  const atrStop = price - sign * config.atrStopMultiple * atrValue;
  let stop = atrStop;
  if (structural !== null) {
    const structuralStop = structural - sign * atrValue * 0.25;
    const distance = Math.abs(price - structuralStop);
    if (distance >= atrValue * 0.5 && distance <= atrValue * 4) stop = structuralStop;
  }
  const risk = Math.abs(price - stop);
  const entryLow = direction === 'long' ? price - atrValue * 0.25 : price - atrValue * 0.1;
  const entryHigh = direction === 'long' ? price + atrValue * 0.1 : price + atrValue * 0.25;
  const targets = config.riskRewardTargets.map((r, i) => ({
    label: `TP${i + 1}`,
    price: price + sign * risk * r,
    rMultiple: r,
  }));
  return {
    direction,
    entryLow,
    entryHigh,
    entryReference: price,
    stopLoss: stop,
    targets,
    riskReward: targets.length ? targets[targets.length - 1].rMultiple : null,
    invalidation:
      direction === 'long'
        ? `Long idea invalid below ${stop.toFixed(4)} (structure break or ${config.atrStopMultiple}×ATR).`
        : `Short idea invalid above ${stop.toFixed(4)} (structure break or ${config.atrStopMultiple}×ATR).`,
  };
}

export interface GenerateSignalInput {
  symbolMeta: SymbolMeta;
  timeframe: Timeframe;
  candles: Candle[];
  context: MarketContext;
  dataStatus: DataStatus;
  dataSource: MarketDataProviderId;
  config?: Partial<SignalEngineConfig>;
  closedCandleConfirmed?: boolean;
}

export function generateSignal(input: GenerateSignalInput): SignalResult {
  const config: SignalEngineConfig = { ...DEFAULT_SIGNAL_CONFIG, ...input.config };
  const components = evaluateConfluence(input.context, config);
  const totalWeight = components.reduce((a, c) => a + c.weight, 0);
  const weighted = components.reduce((a, c) => a + c.score * c.weight, 0);
  const score = totalWeight ? (weighted / totalWeight) * 100 : 0;
  const action = scoreToAction(score, config.minimumConfluence);
  const direction: 'long' | 'short' | 'none' =
    action === 'STRONG_BUY' || action === 'BUY' ? 'long' : action === 'STRONG_SELL' || action === 'SELL' ? 'short' : 'none';

  // Confidence: agreement across components independent of direction sign.
  const netDirection = Math.sign(score) || 0;
  const agreeing = components.filter((c) => Math.sign(c.score) === netDirection && netDirection !== 0);
  const agreeingWeight = agreeing.reduce((a, c) => a + c.weight, 0);
  const confidence = Math.round(
    Math.min(100, Math.abs(score) * 0.75 + (totalWeight ? (agreeingWeight / totalWeight) * 100 : 0) * 0.25),
  );

  const supporting = components
    .filter((c) => c.score !== 0 && Math.sign(c.score) === netDirection)
    .sort((a, b) => Math.abs(b.score * b.weight) - Math.abs(a.score * a.weight))
    .slice(0, 4)
    .map((c) => `${c.label}: ${c.explanation}`);
  const contradicting = components
    .filter((c) => c.score !== 0 && Math.sign(c.score) !== netDirection)
    .sort((a, b) => Math.abs(b.score * b.weight) - Math.abs(a.score * a.weight))
    .slice(0, 4)
    .map((c) => `${c.label}: ${c.explanation}`);

  const expiryBars = 12;
  const timeframeSeconds = inferTimeframeSeconds(input.candles, input.timeframe);

  const reasoning: string[] = [
    `Weighted confluence score ${score.toFixed(1)} / 100 across ${components.length} factor groups.`,
    ...supporting.slice(0, 3),
  ];
  if (contradicting.length) reasoning.push(`Counter-evidence: ${contradicting[0]}`);

  return {
    symbol: input.symbolMeta.symbol,
    timeframe: input.timeframe,
    action,
    score: Number(score.toFixed(2)),
    confidence,
    components,
    supporting,
    contradicting,
    setup: buildSetup(input.context, direction, config),
    marketConditions: {
      trend: input.context.trend.label,
      momentum:
        input.context.momentum.rsi === null
          ? 'unknown'
          : input.context.momentum.rsi > 60
            ? 'bullish'
            : input.context.momentum.rsi < 40
              ? 'bearish'
              : 'neutral',
      volatility:
        input.context.volatility.atrPercent === null
          ? 'unknown'
          : input.context.volatility.atrPercent > 1.2
            ? 'high'
            : input.context.volatility.atrPercent < 0.35
              ? 'low'
              : 'normal',
      structure: input.context.structure.choch
        ? `CHoCH ${input.context.structure.choch}`
        : input.context.structure.bos
          ? `BOS ${input.context.structure.bos}`
          : input.context.structure.bias === 1
            ? 'bullish swings'
            : input.context.structure.bias === -1
              ? 'bearish swings'
              : 'unclear',
      session: input.symbolMeta.session,
    },
    reasoning,
    generatedAt: Math.floor(Date.now() / 1000),
    signalTime: input.candles[input.candles.length - 1]?.time ?? Math.floor(Date.now() / 1000),
    expiresAt: Math.floor(Date.now() / 1000) + expiryBars * timeframeSeconds,
    expiryBars,
    dataStatus: input.dataStatus,
    dataSource: input.dataSource,
    closedCandleConfirmed: input.closedCandleConfirmed ?? true,
    repaintRisk: (input.closedCandleConfirmed ?? true) ? 'none' : 'medium',
    disclaimer:
      'Confluence score describes factor agreement, not probability of profit. No performance or accuracy is guaranteed. Not financial advice.',
    minimumConfluence: config.minimumConfluence,
  };
}

function inferTimeframeSeconds(candles: Candle[], tf: Timeframe): number {
  if (candles.length >= 2) {
    const diff = candles[candles.length - 1].time - candles[candles.length - 2].time;
    if (diff > 0) return diff;
  }
  // Fallback table for a single candle.
  const map: Record<string, number> = { '1s': 1, '5s': 5, '10s': 10, '15s': 15, '30s': 30, M1: 60, M5: 300, M15: 900, M30: 1800, H1: 3600, H4: 14400, D1: 86400, W1: 604800, MN1: 2592000 };
  return map[tf] ?? 300;
}
