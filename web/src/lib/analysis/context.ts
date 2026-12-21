import type { Candle, Timeframe } from '@/types/market';
import { atr, ema, highest, lastNumber, lowest, rsiSafe, sma, stdev } from './mathBridge';
import { dmi, supertrend, zigzag } from '../indicators/trend';
import { computeVolumeProfile } from '../indicators/volume';
import { autoSupportResistance } from '../indicators/levels';
import { recentPatternSummary } from '../indicators/patterns';

/** RSI without importing a full IndicatorDef (used by scanner + signals). */
export function rsiSeries(closes: number[], period = 14): Array<number | null> {
  return rsiSafe(closes, period);
}

export interface TrendState {
  /** −2 … +2, matching STRONG_DOWN … STRONG_UP. */
  classification: number;
  label: 'strong up' | 'up' | 'sideways' | 'down' | 'strong down';
  ema20: number | null;
  ema50: number | null;
  ema200: number | null;
  emaStackBullish: boolean;
  emaStackBearish: boolean;
  slopeAtr: number | null;
}

export interface MomentumState {
  rsi: number | null;
  macd: number | null;
  macdSignal: number | null;
  macdHistogram: number | null;
  macdHistogramPrev: number | null;
  stochK: number | null;
  stochD: number | null;
}

export interface VolatilityState {
  atr: number | null;
  atrPercent: number | null;
  atrExpanding: boolean;
  bbUpper: number | null;
  bbLower: number | null;
  bbWidthPercent: number | null;
  historicalVolPercent: number | null;
}

export interface StructureState {
  bias: 1 | -1 | 0;
  swings: Array<{ time: number; price: number; kind: 'high' | 'low' }>;
  lastSwingHigh: number | null;
  lastSwingLow: number | null;
  bos: 'bullish' | 'bearish' | null;
  choch: 'bullish' | 'bearish' | null;
}

export interface LevelState {
  supports: number[];
  resistances: number[];
  nearestSupport: number | null;
  nearestResistance: number | null;
  pivot: number | null;
}

export interface MarketContext {
  symbol: string;
  timeframe: Timeframe;
  candleCount: number;
  lastClose: number;
  lastTime: number;
  trend: TrendState;
  momentum: MomentumState;
  volatility: VolatilityState;
  structure: StructureState;
  levels: LevelState;
  volume: { last: number; average20: number | null; relative: number | null; obvSlope: number | null };
  supertrend: { value: number | null; direction: 1 | -1 | 0 };
  adx: { adx: number | null; plusDI: number | null; minusDI: number | null };
  patterns: Array<{ name: string; bias: 'bullish' | 'bearish' | 'neutral'; strength: number }>;
  volumeProfile: { poc: number | null; valueAreaHigh: number | null; valueAreaLow: number | null };
  /** Higher timeframe context when the caller supplied it. */
  higher: Record<string, { trend: TrendState; rsi: number | null; lastClose: number }>;
}

function detectStructure(candles: Candle[], deviationPercent = 1.2): StructureState {
  const pivots = zigzag(candles, deviationPercent);
  const swings = pivots.map((p) => ({ time: p.time, price: p.price, kind: p.kind }));
  const highs = swings.filter((s) => s.kind === 'high');
  const lows = swings.filter((s) => s.kind === 'low');
  const lastSwingHigh = highs[highs.length - 1]?.price ?? null;
  const lastSwingLow = lows[lows.length - 1]?.price ?? null;

  // Derive HH/HL or LH/LL from the last two swings of each kind.
  let bias: 1 | -1 | 0 = 0;
  if (highs.length >= 2 && lows.length >= 2) {
    const hh = highs[highs.length - 1].price > highs[highs.length - 2].price;
    const hl = lows[lows.length - 1].price > lows[lows.length - 2].price;
    if (hh && hl) bias = 1;
    else if (!hh && !hl) bias = -1;
  }

  let bos: 'bullish' | 'bearish' | null = null;
  let choch: 'bullish' | 'bearish' | null = null;
  // Walk back from the most recent bars to find the latest structural break.
  const lookback = Math.min(80, candles.length);
  for (let i = candles.length - 1; i >= candles.length - lookback && i > 5; i--) {
    const c = candles[i];
    const priorHigh = highest(candles.slice(0, i).map((x) => x.high), Math.min(20, i))[i - 1];
    const priorLow = lowest(candles.slice(0, i).map((x) => x.low), Math.min(20, i))[i - 1];
    if (priorHigh !== null && c.close > priorHigh) {
      bos = 'bullish';
      if (bias === -1) choch = 'bullish';
      break;
    }
    if (priorLow !== null && c.close < priorLow) {
      bos = 'bearish';
      if (bias === 1) choch = 'bearish';
      break;
    }
  }

  return { bias, swings: swings.slice(-12), lastSwingHigh, lastSwingLow, bos, choch };
}

export function buildMarketContext(
  symbol: string,
  timeframe: Timeframe,
  candles: Candle[],
  higherTimeframes: Record<string, Candle[]> = {},
): MarketContext {
  if (candles.length < 5) throw new Error('Not enough candles to build market context');
  const closes = candles.map((c) => c.close);
  const last = candles[candles.length - 1];

  const ema20 = ema(closes, 20);
  const ema50 = ema(closes, 50);
  const ema200 = ema(closes, 200);
  const e20 = lastNumber(ema20);
  const e50 = lastNumber(ema50);
  const e200 = lastNumber(ema200);

  const atrSeries = atr(candles, 14);
  const atrNow = lastNumber(atrSeries);
  const atrPrev = atrSeries.length > 6 ? atrSeries[atrSeries.length - 6] : null;
  const atrPercent = atrNow !== null && last.close ? (atrNow / last.close) * 100 : null;

  const ema20Prev = ema20[ema20.length - 6] ?? null;
  const slopeAtr =
    e20 !== null && ema20Prev !== null && atrNow
      ? (e20 - (ema20Prev as number)) / atrNow / 5
      : null;

  const stackBull = e20 !== null && e50 !== null && e200 !== null && e20 > e50 && e50 > e200;
  const stackBear = e20 !== null && e50 !== null && e200 !== null && e20 < e50 && e50 < e200;

  let classification = 0;
  if (stackBull && (slopeAtr ?? 0) > 0.05) classification = 2;
  else if (e20 !== null && e50 !== null && e20 > e50) classification = 1;
  else if (stackBear && (slopeAtr ?? 0) < -0.05) classification = -2;
  else if (e20 !== null && e50 !== null && e20 < e50) classification = -1;

  const trend: TrendState = {
    classification,
    label: (['strong down', 'down', 'sideways', 'up', 'strong up'] as const)[classification + 2],
    ema20: e20,
    ema50: e50,
    ema200: e200,
    emaStackBullish: stackBull,
    emaStackBearish: stackBear,
    slopeAtr,
  };

  const rsi = rsiSeries(closes, 14);
  const emaFast = ema(closes, 12);
  const emaSlow = ema(closes, 26);
  const macdLine = closes.map((_, i) =>
    emaFast[i] === null || emaSlow[i] === null ? null : (emaFast[i] as number) - (emaSlow[i] as number),
  );
  const signalLine = ema(macdLine, 9);
  const hist = macdLine.map((v, i) => (v === null || signalLine[i] === null ? null : v - (signalLine[i] as number)));
  const hh = highest(candles.map((c) => c.high), 14);
  const ll = lowest(candles.map((c) => c.low), 14);
  const rawK = closes.map((c, i) => {
    if (hh[i] === null || ll[i] === null) return null;
    const span = (hh[i] as number) - (ll[i] as number);
    return span === 0 ? 50 : ((c - (ll[i] as number)) / span) * 100;
  });
  const stochK = sma(sma(rawK, 3), 3);
  const stochD = sma(stochK, 3);

  const momentum: MomentumState = {
    rsi: lastNumber(rsi),
    macd: lastNumber(macdLine),
    macdSignal: lastNumber(signalLine),
    macdHistogram: lastNumber(hist),
    macdHistogramPrev: hist.length > 2 ? hist[hist.length - 2] : null,
    stochK: lastNumber(stochK),
    stochD: lastNumber(stochD),
  };

  const basis = sma(closes, 20);
  const sd = stdev(closes, 20);
  const basisLast = lastNumber(basis);
  const sdLast = lastNumber(sd);
  const bbUpper = basisLast !== null && sdLast !== null ? basisLast + 2 * sdLast : null;
  const bbLower = basisLast !== null && sdLast !== null ? basisLast - 2 * sdLast : null;
  const logReturns: Array<number | null> = closes.map((v, i) =>
    i === 0 || closes[i - 1] <= 0 ? null : Math.log(v / closes[i - 1]),
  );
  const sdLog = lastNumber(stdev(logReturns, 30));

  const volatility: VolatilityState = {
    atr: atrNow,
    atrPercent,
    atrExpanding: atrNow !== null && atrPrev !== null ? atrNow > (atrPrev as number) * 1.05 : false,
    bbUpper,
    bbLower,
    bbWidthPercent: basisLast && bbUpper !== null && bbLower !== null ? ((bbUpper - bbLower) / basisLast) * 100 : null,
    historicalVolPercent: sdLog !== null ? sdLog * Math.sqrt(252) * 100 : null,
  };

  const structure = detectStructure(candles);
  const sr = autoSupportResistance(candles, { deviationPercent: 1.2, tolerancePercent: 0.35, maxLevels: 8 });
  const supports = sr.filter((z) => z.kind === 'support').map((z) => z.price);
  const resistances = sr.filter((z) => z.kind === 'resistance').map((z) => z.price);

  const volumes = candles.map((c) => c.volume);
  const avgVol = lastNumber(sma(volumes, 20));
  const lastVol = last.volume;
  let obv = 0;
  const obvSeries = candles.map((c, i) => {
    if (i > 0) {
      const prev = candles[i - 1].close;
      if (c.close > prev) obv += c.volume;
      else if (c.close < prev) obv -= c.volume;
    }
    return obv;
  });
  const obvSlope =
    obvSeries.length > 10 && obvSeries[obvSeries.length - 11] !== 0
      ? (obvSeries[obvSeries.length - 1] - obvSeries[obvSeries.length - 11]) / Math.abs(obvSeries[obvSeries.length - 11])
      : null;

  const st = supertrend(candles, 10, 3);
  const dmiRes = dmi(candles, 14);

  const patterns = recentPatternSummary(candles, 3).map((p) => ({ name: p.name, bias: p.bias, strength: p.strength }));
  const profile = computeVolumeProfile(candles.slice(-300), 24);

  const higher: MarketContext['higher'] = {};
  for (const [tf, htfCandles] of Object.entries(higherTimeframes)) {
    if (!htfCandles || htfCandles.length < 30) continue;
    const hCloses = htfCandles.map((c) => c.close);
    const hEma20 = lastNumber(ema(hCloses, 20));
    const hEma50 = lastNumber(ema(hCloses, 50));
    const hEma200 = lastNumber(ema(hCloses, 200));
    const hStackBull = hEma20 !== null && hEma50 !== null && hEma200 !== null && hEma20 > hEma50 && hEma50 > hEma200;
    const hStackBear = hEma20 !== null && hEma50 !== null && hEma200 !== null && hEma20 < hEma50 && hEma50 < hEma200;
    const hClass = hStackBull ? 2 : hStackBear ? -2 : hEma20 !== null && hEma50 !== null ? (hEma20 > hEma50 ? 1 : -1) : 0;
    higher[tf] = {
      trend: {
        classification: hClass,
        label: (['strong down', 'down', 'sideways', 'up', 'strong up'] as const)[hClass + 2],
        ema20: hEma20,
        ema50: hEma50,
        ema200: hEma200,
        emaStackBullish: hStackBull,
        emaStackBearish: hStackBear,
        slopeAtr: null,
      },
      rsi: lastNumber(rsiSeries(hCloses, 14)),
      lastClose: hCloses[hCloses.length - 1],
    };
  }

  return {
    symbol,
    timeframe,
    candleCount: candles.length,
    lastClose: last.close,
    lastTime: last.time,
    trend,
    momentum,
    volatility,
    structure,
    levels: {
      supports,
      resistances,
      nearestSupport: supports.filter((p) => p < last.close).sort((a, b) => b - a)[0] ?? null,
      nearestResistance: resistances.filter((p) => p > last.close).sort((a, b) => a - b)[0] ?? null,
      pivot: (last.high + last.low + last.close) / 3,
    },
    volume: {
      last: lastVol,
      average20: avgVol,
      relative: avgVol ? lastVol / avgVol : null,
      obvSlope,
    },
    supertrend: {
      value: lastNumber(st.line),
      direction: (lastNumber(st.direction) as 1 | -1 | 0) ?? 0,
    },
    adx: {
      adx: lastNumber(dmiRes.adx),
      plusDI: lastNumber(dmiRes.plusDI),
      minusDI: lastNumber(dmiRes.minusDI),
    },
    patterns,
    volumeProfile: {
      poc: profile.poc,
      valueAreaHigh: profile.valueAreaHigh,
      valueAreaLow: profile.valueAreaLow,
    },
    higher,
  };
}
