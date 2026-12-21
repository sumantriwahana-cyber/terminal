import type { Candle } from '@/types/market';
import type { IndicatorDef, IndicatorMarker } from './types';
import { body, isBull, lowerWick, rangeOf, upperWick } from './helpers';
import { PALETTE } from './helpers';

export interface PatternHit {
  index: number;
  time: number;
  name: string;
  bias: 'bullish' | 'bearish' | 'neutral';
  strength: number;
}

/**
 * Deterministic candle-pattern recognition.
 * Every detector requires the bar to be closed; no future data is read.
 */
export function detectPatterns(candles: Candle[], opts: { maxBars?: number } = {}): PatternHit[] {
  const hits: PatternHit[] = [];
  const start = Math.max(3, candles.length - (opts.maxBars ?? 120));
  const avgBody = (i: number, lookback = 14): number => {
    let sum = 0;
    let n = 0;
    for (let j = Math.max(0, i - lookback); j < i; j++) {
      sum += body(candles[j]);
      n++;
    }
    return n ? sum / n : Number.EPSILON;
  };

  for (let i = start; i < candles.length; i++) {
    const c = candles[i];
    const prev = candles[i - 1];
    const prev2 = candles[i - 2];
    const r = rangeOf(c);
    const b = body(c);
    const avg = avgBody(i);

    // Doji — tiny body relative to range.
    if (b <= r * 0.1) hits.push({ index: i, time: c.time, name: 'Doji', bias: 'neutral', strength: 1 });

    // Hammer / Shooting star / Pin bar.
    const upper = upperWick(c);
    const lower = lowerWick(c);
    if (lower >= b * 2 && upper <= b * 0.6 && b > 0) {
      hits.push({ index: i, time: c.time, name: lower > r * 0.6 ? 'Pin Bar (bull)' : 'Hammer', bias: 'bullish', strength: lower > r * 0.6 ? 2 : 1 });
    }
    if (upper >= b * 2 && lower <= b * 0.6 && b > 0) {
      hits.push({ index: i, time: c.time, name: upper > r * 0.6 ? 'Pin Bar (bear)' : 'Shooting Star', bias: 'bearish', strength: upper > r * 0.6 ? 2 : 1 });
    }

    // Engulfing.
    if (isBull(c) && !isBull(prev) && c.close > prev.open && c.open < prev.close && b > avg) {
      hits.push({ index: i, time: c.time, name: 'Bullish Engulfing', bias: 'bullish', strength: 2 });
    }
    if (!isBull(c) && isBull(prev) && c.close < prev.open && c.open > prev.close && b > avg) {
      hits.push({ index: i, time: c.time, name: 'Bearish Engulfing', bias: 'bearish', strength: 2 });
    }

    // Harami.
    if (isBull(c) && !isBull(prev) && c.open > prev.close && c.close < prev.open && body(prev) > b * 2) {
      hits.push({ index: i, time: c.time, name: 'Bullish Harami', bias: 'bullish', strength: 1 });
    }
    if (!isBull(c) && isBull(prev) && c.open < prev.close && c.close > prev.open && body(prev) > b * 2) {
      hits.push({ index: i, time: c.time, name: 'Bearish Harami', bias: 'bearish', strength: 1 });
    }

    // Morning / Evening star (three-bar).
    if (!isBull(prev2) && body(prev) < body(prev2) * 0.5 && isBull(c) && c.close > (prev2.open + prev2.close) / 2) {
      hits.push({ index: i, time: c.time, name: 'Morning Star', bias: 'bullish', strength: 3 });
    }
    if (isBull(prev2) && body(prev) < body(prev2) * 0.5 && !isBull(c) && c.close < (prev2.open + prev2.close) / 2) {
      hits.push({ index: i, time: c.time, name: 'Evening Star', bias: 'bearish', strength: 3 });
    }

    // Inside / outside bars.
    if (c.high <= prev.high && c.low >= prev.low) {
      hits.push({ index: i, time: c.time, name: 'Inside Bar', bias: 'neutral', strength: 1 });
    }
    if (c.high > prev.high && c.low < prev.low) {
      hits.push({ index: i, time: c.time, name: 'Outside Bar', bias: isBull(c) ? 'bullish' : 'bearish', strength: 1 });
    }

    // Three white soldiers / three black crows.
    const threeUp = [prev2, prev, c].every((x) => isBull(x) && body(x) > 0);
    if (threeUp && c.close > prev.close && prev.close > prev2.close) {
      hits.push({ index: i, time: c.time, name: 'Three White Soldiers', bias: 'bullish', strength: 3 });
    }
    const threeDown = [prev2, prev, c].every((x) => !isBull(x) && body(x) > 0);
    if (threeDown && c.close < prev.close && prev.close < prev2.close) {
      hits.push({ index: i, time: c.time, name: 'Three Black Crows', bias: 'bearish', strength: 3 });
    }
  }
  return hits;
}

/** Summary of the most recent patterns, used by the AI and signal engines. */
export function recentPatternSummary(candles: Candle[], lookback = 5): PatternHit[] {
  const hits = detectPatterns(candles, { maxBars: 40 });
  const cutoff = candles.length - lookback;
  return hits.filter((h) => h.index >= cutoff);
}

export const candlePatternsIndicator: IndicatorDef = {
  id: 'candle-patterns',
  name: 'Candle Pattern Recognition',
  shortName: 'PATTERNS',
  category: 'patterns',
  placement: 'overlay',
  description:
    'Doji, Hammer, Shooting Star, Engulfing, Harami, Morning/Evening Star, Pin Bar, Inside/Outside Bar, Three Soldiers/Crows.',
  params: [
    { key: 'maxBars', label: 'Scan bars', type: 'number', default: 120, min: 20, max: 1000, step: 10 },
    { key: 'minStrength', label: 'Min strength', type: 'number', default: 2, min: 1, max: 3, step: 1 },
  ],
  calculate(ctx, params) {
    const maxBars = Math.round(Number(params.maxBars ?? 120));
    const minStrength = Math.round(Number(params.minStrength ?? 2));
    const hits = detectPatterns(ctx.candles, { maxBars }).filter((h) => h.strength >= minStrength);
    const markers: IndicatorMarker[] = hits.slice(-40).map((h) => ({
      time: h.time,
      position: h.bias === 'bearish' ? 'aboveBar' : 'belowBar',
      shape: h.bias === 'bearish' ? 'arrowDown' : h.bias === 'bullish' ? 'arrowUp' : 'circle',
      color: h.bias === 'bearish' ? PALETTE.rose : h.bias === 'bullish' ? PALETTE.green : PALETTE.slate,
      text: h.name,
    }));
    const latest = hits[hits.length - 1];
    return {
      series: [],
      markers,
      values: {
        hits: hits.length,
        bullish: hits.filter((h) => h.bias === 'bullish').length,
        bearish: hits.filter((h) => h.bias === 'bearish').length,
        lastStrength: latest?.strength ?? null,
        lastBias: latest ? (latest.bias === 'bullish' ? 1 : latest.bias === 'bearish' ? -1 : 0) : null,
      },
      notes: hits.slice(-4).map((h) => `${h.name} @ ${new Date(h.time * 1000).toISOString().slice(0, 16)}`),
    };
  },
};
