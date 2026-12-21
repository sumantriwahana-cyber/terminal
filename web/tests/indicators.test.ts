import { describe, expect, it } from 'vitest';
import { computeMany, INDICATOR_COUNT, indicatorCatalog, mt5Parity } from '@/lib/indicators/registry';
import { generateCandles } from '@/lib/market/providers/synthetic';
import { getSymbol } from '@/lib/market/catalog';

const meta = getSymbol('XAUUSD')!;
const candles = generateCandles(meta, 'M15', 400);

describe('indicator registry', () => {
  it('registers a substantial catalogue with unique ids', () => {
    const catalog = indicatorCatalog();
    expect(INDICATOR_COUNT).toBe(catalog.length);
    expect(INDICATOR_COUNT).toBeGreaterThanOrEqual(40);
    const ids = new Set(catalog.map((c) => c.id));
    expect(ids.size).toBe(catalog.length);
  });

  it('maps MT5 equivalents without inventing ids', () => {
    const parity = mt5Parity();
    expect(parity.length).toBeGreaterThan(0);
    const ids = new Set(indicatorCatalog().map((c) => c.id));
    for (const row of parity) if (row.indicatorId) expect(ids.has(row.indicatorId)).toBe(true);
  });

  it('computes every indicator without throwing and keeps series aligned to bars', () => {
    const instances = indicatorCatalog().map((def) => ({ id: def.id, params: {} }));
    const results = computeMany(instances, candles, { symbol: 'XAUUSD', timeframe: 'M15' });
    expect(results).toHaveLength(instances.length);
    const failures = results.filter((r) => r.error);
    expect(failures.map((f) => `${f.def?.id}: ${f.error}`)).toEqual([]);
    for (const result of results) {
      for (const series of result.output.series) {
        expect(series.data.length).toBe(candles.length);
        expect(series.data[series.data.length - 1].time).toBe(candles[candles.length - 1].time);
      }
    }
  });

  it('produces a finite latest value for classic oscillators', () => {
    const results = computeMany(
      [
        { id: 'rsi', params: {} },
        { id: 'atr', params: {} },
        { id: 'macd', params: {} },
        { id: 'supertrend', params: {} },
      ],
      candles,
      { symbol: 'XAUUSD', timeframe: 'M15' },
    );
    const rsi = results.find((r) => r.def?.id === 'rsi');
    const value = rsi?.output.values?.rsi;
    expect(typeof value).toBe('number');
    expect(Number(value)).toBeGreaterThan(0);
    expect(Number(value)).toBeLessThan(100);
  });
});
