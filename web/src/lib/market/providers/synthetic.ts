import type { Candle, SymbolMeta, Timeframe } from '@/types/market';
import { barStart, nextBarStart, timeframeSeconds } from '../timeframes';
import type { MarketDataProvider } from './types';

/**
 * Deterministic simulated market feed.
 *
 * This is the only feed that works with zero credentials, so it powers the
 * public demo. It is ALWAYS reported as `SIMULATED` all the way to the UI —
 * the platform never presents these prices as live market data.
 *
 * Design: the feed is a continuous, deterministic function of (symbol, time),
 * built from octaves of smooth value noise. Because the curve is continuous,
 * any timeframe samples the *same* underlying path — M5, H1 and D1 charts agree
 * with each other, and multi-timeframe confluence analysis is meaningful.
 */

const UINT32 = 0xffffffff;

function fnv1a(input: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** Integer hash → [0,1). */
function hash01(seed: number, n: number): number {
  let x = (seed ^ Math.imul(n, 0x9e3779b1)) >>> 0;
  x ^= x >>> 16;
  x = Math.imul(x, 0x21f0aaad) >>> 0;
  x ^= x >>> 15;
  x = Math.imul(x, 0x735a2d97) >>> 0;
  x ^= x >>> 15;
  return (x >>> 0) / UINT32;
}

const smooth = (t: number) => t * t * (3 - 2 * t);

/** Smooth 1-D value noise in [-1, 1], continuous in x. */
function valueNoise(seed: number, x: number): number {
  const i = Math.floor(x);
  const f = x - i;
  const a = hash01(seed, i) * 2 - 1;
  const b = hash01(seed, i + 1) * 2 - 1;
  return a + (b - a) * smooth(f);
}

interface Octave {
  periodSeconds: number;
  amplitude: number;
}

const OCTAVES: Octave[] = [
  { periodSeconds: 260 * 86400, amplitude: 0.062 },
  { periodSeconds: 110 * 86400, amplitude: 0.038 },
  { periodSeconds: 38 * 86400, amplitude: 0.023 },
  { periodSeconds: 12 * 86400, amplitude: 0.0145 },
  { periodSeconds: 3.5 * 86400, amplitude: 0.0095 },
  { periodSeconds: 86400, amplitude: 0.0058 },
  { periodSeconds: 6 * 3600, amplitude: 0.0032 },
  { periodSeconds: 3600, amplitude: 0.0019 },
  { periodSeconds: 900, amplitude: 0.0011 },
  { periodSeconds: 180, amplitude: 0.00062 },
  { periodSeconds: 60, amplitude: 0.00036 },
  { periodSeconds: 15, amplitude: 0.00018 },
];

/** Anchor so that the simulated path is stable across server restarts. */
const ANCHOR_EPOCH = 1_700_000_000; // 2023-11-14T22:13:20Z

function clusterFactor(seed: number, tSec: number): number {
  // Slow volatility clustering: 0.35 … 1.75
  return 0.8 + 0.45 * valueNoise(seed ^ 0x5bd1e995, tSec / (2.6 * 86400));
}

/**
 * Natural-log offset of price from `basePrice` at time `tSec`.
 * Continuous and differentiable in `tSec`.
 */
function logOffset(meta: SymbolMeta, tSec: number): number {
  const seed = fnv1a(meta.symbol);
  const volScale = Math.max(0.15, meta.dailyVolatility / 0.0098);
  const cluster = clusterFactor(seed, tSec);
  let sum = 0;
  for (let i = 0; i < OCTAVES.length; i++) {
    const o = OCTAVES[i];
    // Short-horizon octaves get the volatility-clustering modulation.
    const mod = o.periodSeconds <= 6 * 86400 ? cluster : 1;
    sum += o.amplitude * mod * valueNoise(seed + i * 7919, (tSec - ANCHOR_EPOCH) / o.periodSeconds);
  }
  return sum * volScale;
}

/** Deterministic mid price for a symbol at a unix-second timestamp. */
export function syntheticPriceAt(meta: SymbolMeta, tSec: number): number {
  const price = meta.basePrice * Math.exp(logOffset(meta, tSec));
  return roundToTick(price, meta);
}

export function roundToTick(price: number, meta: SymbolMeta): number {
  const tick = meta.tickSize;
  const rounded = Math.round(price / tick) * tick;
  return Number(rounded.toFixed(Math.max(0, meta.digits)));
}

/** Slightly irregular but deterministic volume for a bar. */
function barVolume(meta: SymbolMeta, barStartTs: number, seconds: number, range: number): number {
  const seed = fnv1a(`${meta.symbol}:vol`);
  const activity = 0.55 + 1.5 * hash01(seed, Math.floor(barStartTs / Math.max(1, seconds)));
  const minutes = seconds / 60;
  const rangeFactor = 1 + Math.min(4, range / (meta.basePrice * meta.dailyVolatility * 0.02 + 1e-9));
  const base = meta.baseVolume * Math.max(minutes, 0.05) ** 0.72;
  return Math.max(1, Math.round(base * activity * rangeFactor));
}

function isOpenAt(meta: SymbolMeta, tSec: number): boolean {
  const d = new Date(tSec * 1000);
  const dow = d.getUTCDay();
  if ((dow === 0 || dow === 6) && !meta.tradesWeekend) {
    // Friday close 21:00 UTC, Sunday open 22:00 UTC for 24/5 instruments.
    if (dow === 6) return false;
    if (dow === 0) return d.getUTCHours() >= 22;
    return false;
  }
  const minutes = d.getUTCHours() * 60 + d.getUTCMinutes();
  if (meta.sessionsUtc.length === 1 && meta.sessionsUtc[0].start === 0 && meta.sessionsUtc[0].end >= 1440) {
    // 24h instrument: still honour the Friday 21:00 close.
    if (dow === 5 && minutes >= 21 * 60) return false;
    return true;
  }
  return meta.sessionsUtc.some((w) => minutes >= w.start && minutes < w.end);
}

function barIsOpen(meta: SymbolMeta, start: number, seconds: number): boolean {
  if (seconds >= 86400) return true; // daily and higher bars always exist
  // Sample the session at the bar start, middle and end.
  return (
    isOpenAt(meta, start) ||
    isOpenAt(meta, start + Math.floor(seconds / 2)) ||
    isOpenAt(meta, start + Math.max(0, seconds - 1))
  );
}

function buildBar(meta: SymbolMeta, start: number, seconds: number, samples: number): Candle {
  const points: number[] = [];
  for (let i = 0; i <= samples; i++) {
    points.push(syntheticPriceAt(meta, start + (seconds * i) / samples));
  }
  const open = points[0];
  const close = points[points.length - 1];
  let high = Math.max(...points);
  let low = Math.min(...points);
  // Deterministic wick extension so bars look like traded ranges.
  const seed = fnv1a(`${meta.symbol}:wick`);
  const wick = meta.basePrice * meta.dailyVolatility * 0.12;
  high = Math.max(high, high + wick * hash01(seed, start));
  low = Math.min(low, low - wick * hash01(seed + 17, start));
  high = roundToTick(high, meta);
  low = roundToTick(low, meta);
  const safeHigh = Math.max(high, open, close);
  const safeLow = Math.min(low, open, close);
  return {
    time: start,
    open,
    high: safeHigh,
    low: safeLow,
    close,
    volume: barVolume(meta, start, seconds, safeHigh - safeLow),
  };
}

export function generateCandles(meta: SymbolMeta, timeframe: Timeframe, limit: number, nowMs = Date.now()): Candle[] {
  const nowSec = Math.floor(nowMs / 1000);
  const seconds = timeframeSeconds(timeframe);
  const samples = seconds <= 60 ? 6 : seconds <= 3600 ? 10 : 16;
  const currentBar = barStart(timeframe, nowSec);
  const out: Candle[] = [];
  let cursor = currentBar;
  let guard = 0;
  const maxBars = Math.max(limit * 6, 600);
  while (out.length < limit && guard < maxBars) {
    guard++;
    if (seconds < 86400 && !barIsOpen(meta, cursor, seconds)) {
      cursor = previousBar(timeframe, cursor);
      continue;
    }
    out.push(buildBar(meta, cursor, seconds, samples));
    cursor = previousBar(timeframe, cursor);
  }
  return out.reverse();
}

function previousBar(tf: Timeframe, start: number): number {
  const seconds = timeframeSeconds(tf);
  if (tf === 'W1') return start - 7 * 86400;
  if (tf === 'MN1') {
    const d = new Date(start * 1000);
    return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - 1, 1) / 1000;
  }
  return start - seconds;
}

export function syntheticQuote(meta: SymbolMeta, nowMs = Date.now()) {
  const nowSec = Math.floor(nowMs / 1000);
  const last = syntheticPriceAt(meta, nowSec);
  const spread = Number((meta.spreadTicks * meta.tickSize).toFixed(meta.digits));
  const half = spread / 2;
  const bid = roundToTick(last - half, meta);
  const ask = roundToTick(last + half, meta);
  const dayStart = barStart('D1', nowSec);
  const prevClose = syntheticPriceAt(meta, dayStart - 1);
  const today = generateCandles(meta, 'D1', 2, nowMs);
  const todayBar = today[today.length - 1];
  const change = Number((last - prevClose).toFixed(meta.digits));
  return {
    bid,
    ask,
    last,
    high: Math.max(todayBar?.high ?? last, last),
    low: Math.min(todayBar?.low ?? last, last),
    volume: todayBar?.volume ?? 0,
    change,
    changePercent: prevClose === 0 ? 0 : Number(((change / prevClose) * 100).toFixed(3)),
    time: nowMs,
    prevClose,
  };
}

const ALL_TIMEFRAMES = true;

export const syntheticProvider: MarketDataProvider = {
  capabilities: {
    id: 'synthetic',
    label: 'Simulated feed (deterministic)',
    status: 'SIMULATED',
    assetClasses: ['forex', 'metals', 'indices', 'crypto', 'stocks', 'commodities'],
    timeframes: 'all',
    configured: true,
    requiresKey: false,
    notes:
      'Deterministic synthetic OHLCV used for demos and offline development. Prices are NOT market prices and must never be presented as live data.',
  },
  providerSymbol(meta) {
    return meta.symbol;
  },
  async fetchCandles(meta, timeframe, limit) {
    return generateCandles(meta, timeframe, limit);
  },
  async fetchQuote(meta) {
    const q = syntheticQuote(meta);
    return {
      bid: q.bid,
      ask: q.ask,
      last: q.last,
      high: q.high,
      low: q.low,
      volume: q.volume,
      change: q.change,
      changePercent: q.changePercent,
      time: q.time,
    };
  },
};

export const __test = { fnv1a, valueNoise, ALL_TIMEFRAMES, nextBarStart };
