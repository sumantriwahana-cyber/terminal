import type { Candle } from '@/types/market';
import type { IndicatorDef, IndicatorOutput } from './types';
import type { Nullable } from './math';
import { atr, ema, highest, lastNumber, lowest, sma, stdev, trueRange } from './math';
import { makeSeries, PALETTE, SOURCE_OPTIONS, num, sourceSeries, str } from './helpers';

// ── ATR ──────────────────────────────────────────────────────────────────────
export const atrIndicator: IndicatorDef = {
  id: 'atr',
  name: 'Average True Range',
  shortName: 'ATR',
  category: 'volatility',
  placement: 'pane',
  description: 'Wilder’s average true range — the volatility unit used for stops and targets.',
  mt5Equivalent: 'ATR',
  params: [{ key: 'period', label: 'Length', type: 'number', default: 14, min: 1, max: 200, step: 1 }],
  calculate(ctx, params) {
    const period = Math.round(num(params, 'period', 14));
    const values = atr(ctx.candles, period);
    return {
      series: [makeSeries(ctx.candles, values, { id: 'atr', label: `ATR ${period}`, color: PALETTE.amber, pane: 'pane' })],
      values: { atr: lastNumber(values) },
    };
  },
};

// ── Bollinger Bands ──────────────────────────────────────────────────────────
export const bollingerIndicator: IndicatorDef = {
  id: 'bb',
  name: 'Bollinger Bands',
  shortName: 'BB',
  category: 'volatility',
  placement: 'overlay',
  description: 'SMA basis with ±N standard deviation bands (MT5 Bollinger Bands).',
  mt5Equivalent: 'Bollinger Bands',
  params: [
    { key: 'period', label: 'Length', type: 'number', default: 20, min: 2, max: 300, step: 1 },
    { key: 'deviation', label: 'Deviation', type: 'number', default: 2, min: 0.1, max: 10, step: 0.1 },
    { key: 'source', label: 'Source', type: 'source', default: 'close', options: SOURCE_OPTIONS },
  ],
  calculate(ctx, params) {
    const period = Math.round(num(params, 'period', 20));
    const dev = num(params, 'deviation', 2);
    const src = sourceSeries(ctx.candles, str(params, 'source', 'close') as never);
    const basis = sma(src, period);
    const sd = stdev(src, period);
    const upper = basis.map((b, i) => (b === null || sd[i] === null ? null : b + dev * (sd[i] as number)));
    const lower = basis.map((b, i) => (b === null || sd[i] === null ? null : b - dev * (sd[i] as number)));
    const width = basis.map((b, i) => (b === null || upper[i] === null || lower[i] === null || b === 0 ? null : (((upper[i] as number) - (lower[i] as number)) / b) * 100));
    return {
      series: [
        makeSeries(ctx.candles, upper, { id: 'bb-u', label: 'Upper', color: PALETTE.rose }),
        makeSeries(ctx.candles, basis, { id: 'bb-m', label: 'Basis', color: PALETTE.slate, lineStyle: 'dashed' }),
        makeSeries(ctx.candles, lower, { id: 'bb-l', label: 'Lower', color: PALETTE.green }),
        makeSeries(ctx.candles, width, { id: 'bb-w', label: 'Width %', color: PALETTE.violet, pane: 'pane', lineWidth: 1 }),
      ],
      values: { upper: lastNumber(upper), middle: lastNumber(basis), lower: lastNumber(lower), width: lastNumber(width) },
    };
  },
};

// ── Keltner Channels ─────────────────────────────────────────────────────────
export const keltnerIndicator: IndicatorDef = {
  id: 'keltner',
  name: 'Keltner Channels',
  shortName: 'KC',
  category: 'volatility',
  placement: 'overlay',
  description: 'EMA basis wrapped by ATR-scaled bands.',
  params: [
    { key: 'period', label: 'Length', type: 'number', default: 20, min: 2, max: 300, step: 1 },
    { key: 'multiplier', label: 'ATR Multiple', type: 'number', default: 2, min: 0.1, max: 10, step: 0.1 },
    { key: 'atrPeriod', label: 'ATR Length', type: 'number', default: 14, min: 1, max: 200, step: 1 },
  ],
  calculate(ctx, params) {
    const period = Math.round(num(params, 'period', 20));
    const mult = num(params, 'multiplier', 2);
    const basis = ema(ctx.candles.map((c) => c.close), period);
    const a = atr(ctx.candles, Math.round(num(params, 'atrPeriod', 14)));
    const upper = basis.map((b, i) => (b === null || a[i] === null ? null : b + mult * (a[i] as number)));
    const lower = basis.map((b, i) => (b === null || a[i] === null ? null : b - mult * (a[i] as number)));
    return {
      series: [
        makeSeries(ctx.candles, upper, { id: 'kc-u', label: 'Upper', color: PALETTE.sky }),
        makeSeries(ctx.candles, basis, { id: 'kc-m', label: 'Basis', color: PALETTE.slate, lineStyle: 'dashed' }),
        makeSeries(ctx.candles, lower, { id: 'kc-l', label: 'Lower', color: PALETTE.sky }),
      ],
      values: { upper: lastNumber(upper), middle: lastNumber(basis), lower: lastNumber(lower) },
    };
  },
};

// ── Donchian Channels ────────────────────────────────────────────────────────
export const donchianIndicator: IndicatorDef = {
  id: 'donchian',
  name: 'Donchian Channels',
  shortName: 'DC',
  category: 'volatility',
  placement: 'overlay',
  description: 'Highest high and lowest low over N bars with a mid line.',
  params: [{ key: 'period', label: 'Length', type: 'number', default: 20, min: 2, max: 300, step: 1 }],
  calculate(ctx, params) {
    const period = Math.round(num(params, 'period', 20));
    const upper = highest(ctx.candles.map((c) => c.high), period);
    const lower = lowest(ctx.candles.map((c) => c.low), period);
    const mid = upper.map((u, i) => (u === null || lower[i] === null ? null : (u + (lower[i] as number)) / 2));
    return {
      series: [
        makeSeries(ctx.candles, upper, { id: 'dc-u', label: `Upper ${period}`, color: PALETTE.teal }),
        makeSeries(ctx.candles, mid, { id: 'dc-m', label: 'Mid', color: PALETTE.slate, lineStyle: 'dashed' }),
        makeSeries(ctx.candles, lower, { id: 'dc-l', label: 'Lower', color: PALETTE.teal }),
      ],
      values: { upper: lastNumber(upper), middle: lastNumber(mid), lower: lastNumber(lower) },
    };
  },
};

// ── Standard deviation ───────────────────────────────────────────────────────
export const stdDevIndicator: IndicatorDef = {
  id: 'stdev',
  name: 'Standard Deviation',
  shortName: 'STDDEV',
  category: 'volatility',
  placement: 'pane',
  description: 'Statistical dispersion of the source over N bars.',
  mt5Equivalent: 'Standard Deviation',
  params: [
    { key: 'period', label: 'Length', type: 'number', default: 20, min: 2, max: 300, step: 1 },
    { key: 'source', label: 'Source', type: 'source', default: 'close', options: SOURCE_OPTIONS },
  ],
  calculate(ctx, params) {
    const period = Math.round(num(params, 'period', 20));
    const sd = stdev(sourceSeries(ctx.candles, str(params, 'source', 'close') as never), period, true);
    return { series: [makeSeries(ctx.candles, sd, { id: 'stdev', label: `StdDev ${period}`, color: PALETTE.violet, pane: 'pane' })], values: { stdev: lastNumber(sd) } };
  },
};

// ── Chaikin Volatility ───────────────────────────────────────────────────────
export const chaikinVolatilityIndicator: IndicatorDef = {
  id: 'chaikin-volatility',
  name: 'Chaikin Volatility',
  shortName: 'CHV',
  category: 'volatility',
  placement: 'pane',
  description: 'Rate of change of an EMA of the high-low range.',
  params: [
    { key: 'period', label: 'EMA Length', type: 'number', default: 10, min: 1, max: 200, step: 1 },
    { key: 'rocPeriod', label: 'ROC Length', type: 'number', default: 10, min: 1, max: 200, step: 1 },
  ],
  calculate(ctx, params) {
    const period = Math.round(num(params, 'period', 10));
    const rocPeriod = Math.round(num(params, 'rocPeriod', 10));
    const range = ctx.candles.map((c) => c.high - c.low);
    const smooth = ema(range, period);
    const chv: Nullable = smooth.map((v, i) => {
      const prev = smooth[i - rocPeriod];
      if (v === null || prev === null || prev === undefined || prev === 0) return null;
      return ((v - prev) / prev) * 100;
    });
    return { series: [makeSeries(ctx.candles, chv, { id: 'chv', label: 'Chaikin Volatility', color: PALETTE.orange, pane: 'pane' })], levels: [{ price: 0, label: '0', color: PALETTE.slate, style: 'dotted' }], values: { chaikinVolatility: lastNumber(chv) } };
  },
};

// ── Historical volatility ────────────────────────────────────────────────────
export const historicalVolatilityIndicator: IndicatorDef = {
  id: 'historical-volatility',
  name: 'Historical Volatility',
  shortName: 'HV',
  category: 'volatility',
  placement: 'pane',
  description: 'Annualised standard deviation of log returns.',
  params: [
    { key: 'period', label: 'Length', type: 'number', default: 30, min: 5, max: 300, step: 1 },
    { key: 'annualisation', label: 'Periods / Year', type: 'number', default: 252, min: 1, max: 100000, step: 1 },
  ],
  calculate(ctx, params) {
    const period = Math.round(num(params, 'period', 30));
    const annual = num(params, 'annualisation', 252);
    const closes = ctx.candles.map((c) => c.close);
    const logReturns: Nullable = closes.map((v, i) => {
      if (i === 0 || closes[i - 1] <= 0 || v <= 0) return null;
      return Math.log(v / closes[i - 1]);
    });
    const sd = stdev(logReturns, period);
    const hv = sd.map((v) => (v === null ? null : v * Math.sqrt(annual) * 100));
    return { series: [makeSeries(ctx.candles, hv, { id: 'hv', label: `HV ${period}`, color: PALETTE.pink, pane: 'pane' })], values: { historicalVolatility: lastNumber(hv) } };
  },
};

// ── Volatility stop ──────────────────────────────────────────────────────────
export const volatilityStopIndicator: IndicatorDef = {
  id: 'volatility-stop',
  name: 'Volatility Stop',
  shortName: 'VSTOP',
  category: 'volatility',
  placement: 'overlay',
  description: 'ATR trailing stop that flips with trend direction (Volatility Stop / Chandelier style).',
  params: [
    { key: 'period', label: 'ATR Length', type: 'number', default: 14, min: 1, max: 200, step: 1 },
    { key: 'multiplier', label: 'Multiplier', type: 'number', default: 3, min: 0.5, max: 10, step: 0.1 },
  ],
  calculate(ctx, params) {
    const period = Math.round(num(params, 'period', 14));
    const mult = num(params, 'multiplier', 3);
    const a = atr(ctx.candles, period);
    const stopUp: Nullable = new Array(ctx.candles.length).fill(null);
    const stopDown: Nullable = new Array(ctx.candles.length).fill(null);
    let trend: 1 | -1 = 1;
    let stop: number | null = null;
    for (let i = 0; i < ctx.candles.length; i++) {
      const c = ctx.candles[i];
      const av = a[i];
      if (av === null) continue;
      const up = (c.high + c.low) / 2 + mult * av;
      const down = (c.high + c.low) / 2 - mult * av;
      if (stop === null) {
        stop = down;
        trend = 1;
      } else if (trend === 1) {
        stop = Math.max(stop, down);
        if (c.close < stop) {
          trend = -1;
          stop = up;
        }
      } else {
        stop = Math.min(stop, up);
        if (c.close > stop) {
          trend = 1;
          stop = down;
        }
      }
      if (trend === 1) stopDown[i] = stop;
      else stopUp[i] = stop;
    }
    const lastStop = lastNumber(trend === 1 ? stopDown : stopUp);
    return {
      series: [
        makeSeries(ctx.candles, stopDown, { id: 'vstop-long', label: 'Long stop', color: PALETTE.green, lineWidth: 2 }),
        makeSeries(ctx.candles, stopUp, { id: 'vstop-short', label: 'Short stop', color: PALETTE.rose, lineWidth: 2 }),
      ],
      values: { stop: lastStop, direction: trend },
    };
  },
};

// ── Average range ────────────────────────────────────────────────────────────
export const averageRangeIndicator: IndicatorDef = {
  id: 'average-range',
  name: 'Average Range',
  shortName: 'AvgRange',
  category: 'volatility',
  placement: 'pane',
  description: 'SMA of (high − low): a plain-language volatility gauge.',
  params: [{ key: 'period', label: 'Length', type: 'number', default: 14, min: 1, max: 200, step: 1 }],
  calculate(ctx, params) {
    const period = Math.round(num(params, 'period', 14));
    const values = sma(ctx.candles.map((c) => c.high - c.low), period);
    return { series: [makeSeries(ctx.candles, values, { id: 'avg-range', label: `Avg Range ${period}`, color: PALETTE.slate, pane: 'pane' })], values: { averageRange: lastNumber(values) } };
  },
};

export function trueRangeSeries(candles: Candle[]): number[] {
  return trueRange(candles);
}

export const VOLATILITY_INDICATORS: IndicatorDef[] = [
  atrIndicator, bollingerIndicator, keltnerIndicator, donchianIndicator, stdDevIndicator,
  chaikinVolatilityIndicator, historicalVolatilityIndicator, volatilityStopIndicator,
  averageRangeIndicator,
];

export type { IndicatorOutput };
