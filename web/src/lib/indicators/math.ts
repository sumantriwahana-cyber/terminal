/**
 * Indicator math primitives.
 *
 * Every function returns an array aligned 1:1 with the input series, using
 * `null` for "not enough history yet". This makes plotting trivial and keeps
 * warm-up periods visible instead of silently back-filling values.
 */

export type Nullable = Array<number | null>;

export function sma(values: Array<number | null>, period: number): Nullable {
  const out: Nullable = new Array(values.length).fill(null);
  let sum = 0;
  let count = 0;
  const queue: number[] = [];
  for (let i = 0; i < values.length; i++) {
    const v = values[i];
    if (v === null || !Number.isFinite(v)) {
      queue.length = 0;
      sum = 0;
      count = 0;
      continue;
    }
    queue.push(v);
    sum += v;
    count++;
    if (queue.length > period) {
      sum -= queue.shift()!;
      count--;
    }
    if (count === period) out[i] = sum / period;
  }
  return out;
}

/** Exponential moving average seeded with the SMA of the first `period` values. */
export function ema(values: Array<number | null>, period: number): Nullable {
  const out: Nullable = new Array(values.length).fill(null);
  const k = 2 / (period + 1);
  let prev: number | null = null;
  let seedSum = 0;
  let seedCount = 0;
  for (let i = 0; i < values.length; i++) {
    const v = values[i];
    if (v === null || !Number.isFinite(v)) continue;
    if (prev === null) {
      seedSum += v;
      seedCount++;
      if (seedCount === period) {
        prev = seedSum / period;
        out[i] = prev;
      }
      continue;
    }
    prev = v * k + prev * (1 - k);
    out[i] = prev;
  }
  return out;
}

/** Wilder's smoothing (used by RSI, ATR, ADX). */
export function rma(values: Array<number | null>, period: number): Nullable {
  const out: Nullable = new Array(values.length).fill(null);
  let prev: number | null = null;
  let sum = 0;
  let count = 0;
  for (let i = 0; i < values.length; i++) {
    const v = values[i];
    if (v === null || !Number.isFinite(v)) continue;
    if (prev === null) {
      sum += v;
      count++;
      if (count === period) {
        prev = sum / period;
        out[i] = prev;
      }
      continue;
    }
    prev = (prev * (period - 1) + v) / period;
    out[i] = prev;
  }
  return out;
}

export function wma(values: Array<number | null>, period: number): Nullable {
  const out: Nullable = new Array(values.length).fill(null);
  for (let i = period - 1; i < values.length; i++) {
    let num = 0;
    let den = 0;
    let ok = true;
    for (let j = 0; j < period; j++) {
      const v = values[i - period + 1 + j];
      if (v === null || !Number.isFinite(v)) { ok = false; break; }
      const w = j + 1;
      num += v * w;
      den += w;
    }
    if (ok) out[i] = num / den;
  }
  return out;
}

export function vwma(values: Array<number | null>, volumes: number[], period: number): Nullable {
  const out: Nullable = new Array(values.length).fill(null);
  for (let i = period - 1; i < values.length; i++) {
    let pv = 0;
    let vol = 0;
    let ok = true;
    for (let j = 0; j < period; j++) {
      const v = values[i - period + 1 + j];
      const q = volumes[i - period + 1 + j];
      if (v === null || !Number.isFinite(v) || !Number.isFinite(q)) { ok = false; break; }
      pv += v * q;
      vol += q;
    }
    if (ok && vol > 0) out[i] = pv / vol;
  }
  return out;
}

export function dema(values: Array<number | null>, period: number): Nullable {
  const e1 = ema(values, period);
  const e2 = ema(e1, period);
  return values.map((_, i) => (e1[i] === null || e2[i] === null ? null : 2 * (e1[i] as number) - (e2[i] as number)));
}

export function tema(values: Array<number | null>, period: number): Nullable {
  const e1 = ema(values, period);
  const e2 = ema(e1, period);
  const e3 = ema(e2, period);
  return values.map((_, i) =>
    e1[i] === null || e2[i] === null || e3[i] === null
      ? null
      : 3 * (e1[i] as number) - 3 * (e2[i] as number) + (e3[i] as number),
  );
}

export function hma(values: Array<number | null>, period: number): Nullable {
  const half = Math.max(1, Math.floor(period / 2));
  const sqrtPeriod = Math.max(1, Math.round(Math.sqrt(period)));
  const wmaHalf = wma(values, half);
  const wmaFull = wma(values, period);
  const diff = values.map((_, i) =>
    wmaHalf[i] === null || wmaFull[i] === null ? null : 2 * (wmaHalf[i] as number) - (wmaFull[i] as number),
  );
  return wma(diff, sqrtPeriod);
}

export function zlema(values: Array<number | null>, period: number): Nullable {
  const lag = Math.floor((period - 1) / 2);
  const adjusted: Nullable = values.map((v, i) => {
    const prev = values[i - lag];
    if (v === null || prev === null || prev === undefined) return v === null ? null : v;
    return v + (v - prev);
  });
  return ema(adjusted, period);
}

export function kama(values: Array<number | null>, period = 10, fast = 2, slow = 30): Nullable {
  const out: Nullable = new Array(values.length).fill(null);
  const fastSC = 2 / (fast + 1);
  const slowSC = 2 / (slow + 1);
  let prevKama: number | null = null;
  for (let i = 0; i < values.length; i++) {
    if (i < period) continue;
    const current = values[i];
    const back = values[i - period];
    if (current === null || back === null) continue;
    let volatility = 0;
    let ok = true;
    for (let j = i - period + 1; j <= i; j++) {
      const a = values[j];
      const b = values[j - 1];
      if (a === null || b === null) { ok = false; break; }
      volatility += Math.abs(a - b);
    }
    if (!ok || volatility === 0) { prevKama = prevKama ?? current; out[i] = prevKama; continue; }
    const er = Math.abs(current - back) / volatility;
    const sc = (er * (fastSC - slowSC) + slowSC) ** 2;
    prevKama = prevKama === null ? current : prevKama + sc * (current - prevKama);
    out[i] = prevKama;
  }
  return out;
}

export function highest(values: number[], period: number): Nullable {
  const out: Nullable = new Array(values.length).fill(null);
  for (let i = period - 1; i < values.length; i++) {
    let max = -Infinity;
    for (let j = 0; j < period; j++) max = Math.max(max, values[i - j]);
    out[i] = max;
  }
  return out;
}

export function lowest(values: number[], period: number): Nullable {
  const out: Nullable = new Array(values.length).fill(null);
  for (let i = period - 1; i < values.length; i++) {
    let min = Infinity;
    for (let j = 0; j < period; j++) min = Math.min(min, values[i - j]);
    out[i] = min;
  }
  return out;
}

export function stdev(values: Array<number | null>, period: number, biased = false): Nullable {
  const out: Nullable = new Array(values.length).fill(null);
  for (let i = period - 1; i < values.length; i++) {
    let sum = 0;
    let count = 0;
    for (let j = 0; j < period; j++) {
      const v = values[i - j];
      if (v === null || !Number.isFinite(v)) { count = 0; break; }
      sum += v;
      count++;
    }
    if (count !== period) continue;
    const mean = sum / period;
    let sq = 0;
    for (let j = 0; j < period; j++) {
      const d = (values[i - j] as number) - mean;
      sq += d * d;
    }
    const divisor = biased ? period : period - 1;
    out[i] = Math.sqrt(sq / divisor);
  }
  return out;
}

export function trueRange(candles: { high: number; low: number; close: number }[]): number[] {
  return candles.map((c, i) => {
    if (i === 0) return c.high - c.low;
    const prevClose = candles[i - 1].close;
    return Math.max(c.high - c.low, Math.abs(c.high - prevClose), Math.abs(c.low - prevClose));
  });
}

export function atr(candles: { high: number; low: number; close: number }[], period = 14): Nullable {
  return rma(trueRange(candles), period);
}

export function change(values: number[], period = 1): Nullable {
  return values.map((v, i) => (i < period ? null : v - values[i - period]));
}

/** Percent rate of change (×100). */
export function roc(values: number[], period = 1): Nullable {
  return values.map((v, i) => {
    if (i < period) return null;
    const prev = values[i - period];
    return prev === 0 ? null : ((v - prev) / prev) * 100;
  });
}

export function sum(values: Array<number | null>, period: number): Nullable {
  const out: Nullable = new Array(values.length).fill(null);
  for (let i = period - 1; i < values.length; i++) {
    let s = 0;
    let ok = true;
    for (let j = 0; j < period; j++) {
      const v = values[i - j];
      if (v === null || !Number.isFinite(v)) { ok = false; break; }
      s += v;
    }
    if (ok) out[i] = s;
  }
  return out;
}

/** Simple linear-regression slope of the last `period` values (price units per bar). */
export function linregSlope(values: Array<number | null>, period: number): Nullable {
  const out: Nullable = new Array(values.length).fill(null);
  for (let i = period - 1; i < values.length; i++) {
    let sumX = 0, sumY = 0, sumXY = 0, sumXX = 0;
    let ok = true;
    for (let j = 0; j < period; j++) {
      const v = values[i - period + 1 + j];
      if (v === null || !Number.isFinite(v)) { ok = false; break; }
      sumX += j;
      sumY += v;
      sumXY += j * v;
      sumXX += j * j;
    }
    if (!ok) continue;
    const denom = period * sumXX - sumX * sumX;
    if (denom === 0) continue;
    out[i] = (period * sumXY - sumX * sumY) / denom;
  }
  return out;
}

export function lastNumber(arr: Nullable): number | null {
  for (let i = arr.length - 1; i >= 0; i--) {
    const v = arr[i];
    if (v !== null && v !== undefined && Number.isFinite(v)) return v;
  }
  return null;
}

export function lastValue(arr: Nullable): number | null {
  return lastNumber(arr);
}

export function crossOver(a: Nullable, b: Nullable): boolean[] {
  return a.map((_, i) => {
    if (i === 0) return false;
    const a0 = a[i - 1], a1 = a[i], b0 = b[i - 1], b1 = b[i];
    if ([a0, a1, b0, b1].some((v) => v === null || !Number.isFinite(v as number))) return false;
    return (a0 as number) <= (b0 as number) && (a1 as number) > (b1 as number);
  });
}

export function crossUnder(a: Nullable, b: Nullable): boolean[] {
  return a.map((_, i) => {
    if (i === 0) return false;
    const a0 = a[i - 1], a1 = a[i], b0 = b[i - 1], b1 = b[i];
    if ([a0, a1, b0, b1].some((v) => v === null || !Number.isFinite(v as number))) return false;
    return (a0 as number) >= (b0 as number) && (a1 as number) < (b1 as number);
  });
}

export function median(values: number[]): number {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

export function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export function round(v: number, digits = 4): number {
  const f = 10 ** digits;
  return Math.round(v * f) / f;
}
