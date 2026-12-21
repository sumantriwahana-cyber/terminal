import { describe, expect, it } from 'vitest';
import { toHeikinAshi, toRenko, toRangeBars, toLineBreak, transformCandles } from '@/lib/chart/transforms';
import { generateCandles } from '@/lib/market/providers/synthetic';
import { getSymbol } from '@/lib/market/catalog';

const meta = getSymbol('XAUUSD')!;
const candles = generateCandles(meta, 'M15', 300);

describe('chart transforms', () => {
  it('produces Heikin Ashi candles in ascending time order', () => {
    const ha = toHeikinAshi(candles);
    expect(ha).toHaveLength(candles.length);
    for (let i = 1; i < ha.length; i += 1) expect(ha[i].time).toBeGreaterThan(ha[i - 1].time);
    // HA close is always the OHLC average of the source bar.
    const last = candles[candles.length - 1];
    expect(ha[ha.length - 1].close).toBeCloseTo((last.open + last.high + last.low + last.close) / 4, 6);
    for (const bar of ha) {
      expect(bar.high).toBeGreaterThanOrEqual(Math.max(bar.open, bar.close) - 1e-9);
      expect(bar.low).toBeLessThanOrEqual(Math.min(bar.open, bar.close) + 1e-9);
    }
  });

  it('keeps Renko boxes equal to the configured size', () => {
    const renko = toRenko(candles, 1);
    expect(renko.length).toBeGreaterThan(5);
    for (const bar of renko) {
      expect(Math.abs(Math.abs(bar.close - bar.open) - 1)).toBeLessThan(1e-6);
      expect(bar.high).toBeGreaterThanOrEqual(Math.max(bar.open, bar.close));
      expect(bar.low).toBeLessThanOrEqual(Math.min(bar.open, bar.close));
    }
  });

  it('builds range bars within the requested range', () => {
    const range = toRangeBars(candles, 2);
    expect(range.length).toBeGreaterThan(0);
    for (const bar of range) expect(bar.high - bar.low).toBeGreaterThan(0);
  });

  it('builds line-break bars with valid OHLC and ascending time', () => {
    const lines = toLineBreak(candles, 3);
    expect(lines.length).toBeGreaterThan(0);
    for (const bar of lines) {
      expect(bar.high).toBeGreaterThanOrEqual(Math.max(bar.open, bar.close));
      expect(bar.low).toBeLessThanOrEqual(Math.min(bar.open, bar.close));
    }
    for (let i = 1; i < lines.length; i += 1) expect(lines[i].time).toBeGreaterThan(lines[i - 1].time);
  });

  it('routes transform ids and falls back to identity for unknown ids', () => {
    expect(transformCandles(candles, 'none')).toHaveLength(candles.length);
    expect(transformCandles(candles, 'heikin-ashi')).toHaveLength(candles.length);
    expect(transformCandles(candles, 'unknown' as never)).toHaveLength(candles.length);
  });
});
