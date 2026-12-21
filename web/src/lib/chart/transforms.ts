import type { Candle } from '@/types/market';

/**
 * Chart-type transforms. Every one of these is a real OHLCV transformation —
 * chart types that would need a bespoke renderer (hollow candles, Kagi,
 * Point & Figure) are intentionally NOT offered in the UI.
 */

export function toHeikinAshi(candles: Candle[]): Candle[] {
  const out: Candle[] = [];
  for (let i = 0; i < candles.length; i++) {
    const c = candles[i];
    const prev = out[i - 1];
    const close = (c.open + c.high + c.low + c.close) / 4;
    const open = prev ? (prev.open + prev.close) / 2 : (c.open + c.close) / 2;
    out.push({
      time: c.time,
      open,
      high: Math.max(c.high, open, close),
      low: Math.min(c.low, open, close),
      close,
      volume: c.volume,
    });
  }
  return out;
}

/** Renko bricks derived from close-to-close movement in fixed box sizes. */
export function toRenko(candles: Candle[], boxSize?: number): Candle[] {
  if (candles.length < 2) return candles;
  const closes = candles.map((c) => c.close);
  const typicalRange =
    candles.reduce((a, c) => a + Math.abs(c.high - c.low), 0) / candles.length;
  const box = boxSize && boxSize > 0 ? boxSize : Math.max(typicalRange * 2, 1e-9);
  const bricks: Candle[] = [];
  let anchor = closes[0];
  let lastTime = candles[0].time;
  for (let i = 1; i < closes.length; i++) {
    const price = closes[i];
    while (Math.abs(price - anchor) >= box) {
      const up = price > anchor;
      const open = anchor;
      const close = up ? anchor + box : anchor - box;
      // Spread bricks across the source bar's timestamp so they stay ordered.
      const time = Math.min(candles[i].time, lastTime + 1);
      bricks.push({
        time,
        open,
        high: Math.max(open, close),
        low: Math.min(open, close),
        close,
        volume: candles[i].volume / Math.max(1, Math.round(Math.abs(price - anchor) / box)),
      });
      anchor = close;
      lastTime = time;
    }
  }
  // Shift brick timestamps to be strictly increasing.
  for (let i = 1; i < bricks.length; i++) {
    if (bricks[i].time <= bricks[i - 1].time) bricks[i].time = bricks[i - 1].time + 1;
  }
  return bricks.length ? bricks : candles.slice(-1);
}

/** Range bars: each bar spans at least `rangeSize` of price movement. */
export function toRangeBars(candles: Candle[], rangeSize?: number): Candle[] {
  if (!candles.length) return candles;
  const avgRange = candles.reduce((a, c) => a + (c.high - c.low), 0) / candles.length;
  const target = rangeSize && rangeSize > 0 ? rangeSize : Math.max(avgRange * 1.5, 1e-9);
  const out: Candle[] = [];
  let current: Candle | null = null;
  for (const c of candles) {
    if (!current) {
      current = { ...c };
      continue;
    }
    current.high = Math.max(current.high, c.high);
    current.low = Math.min(current.low, c.low);
    current.close = c.close;
    current.volume += c.volume;
    if (current.high - current.low >= target) {
      out.push(current);
      current = null;
    }
  }
  if (current && out.length) out.push(current);
  return out.length ? out : candles;
}

/** Three-line break: closes a new line only after N consecutive higher/lower closes. */
export function toLineBreak(candles: Candle[], lines = 3): Candle[] {
  if (candles.length < 2) return candles;
  const out: Candle[] = [];
  const closes = candles.map((c) => c.close);
  let direction = 0;
  let count = 0;
  let lastClose = closes[0];
  for (let i = 1; i < candles.length; i++) {
    const price = closes[i];
    const nextDirection = price > lastClose ? 1 : price < lastClose ? -1 : direction;
    if (nextDirection === direction) {
      count++;
    } else {
      direction = nextDirection;
      count = 1;
    }
    if (count >= lines || out.length === 0) {
      out.push({
        time: candles[i].time,
        open: lastClose,
        high: Math.max(lastClose, price),
        low: Math.min(lastClose, price),
        close: price,
        volume: candles[i].volume,
      });
      lastClose = price;
      count = 0;
    }
  }
  return out.length ? out : candles;
}

export type TransformId = 'none' | 'heikin-ashi' | 'renko' | 'range-bars' | 'line-break';

export function transformCandles(candles: Candle[], id: TransformId, opts: { boxSize?: number; rangeSize?: number; lines?: number } = {}): Candle[] {
  switch (id) {
    case 'heikin-ashi': return toHeikinAshi(candles);
    case 'renko': return toRenko(candles, opts.boxSize);
    case 'range-bars': return toRangeBars(candles, opts.rangeSize);
    case 'line-break': return toLineBreak(candles, opts.lines ?? 3);
    default: return candles;
  }
}

/** Simple moving average used by chart overlays that need a quick volume mean. */
export function mean(values: number[]): number {
  if (!values.length) return 0;
  return values.reduce((a, b) => a + b, 0) / values.length;
}
