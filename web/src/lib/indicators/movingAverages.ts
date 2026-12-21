import type { IndicatorDef, IndicatorOutput, IndicatorParams } from './types';
import { dema, ema, hma, kama, lastNumber, sma, rma, tema, vwma, wma, zlema } from './math';
import { makeSeries, PALETTE, SOURCE_OPTIONS, num, sourceSeries, str } from './helpers';
import type { Candle } from '@/types/market';

const maParam = (period: number) => [
  { key: 'period', label: 'Length', type: 'number' as const, default: period, min: 1, max: 500, step: 1 },
  { key: 'source', label: 'Source', type: 'source' as const, default: 'close', options: SOURCE_OPTIONS },
];

function simpleMA(
  id: string,
  name: string,
  shortName: string,
  defaultPeriod: number,
  color: string,
  fn: (values: number[], c: Candle[], period: number) => Array<number | null>,
  description: string,
): IndicatorDef {
  return {
    id, name, shortName,
    category: 'trend',
    placement: 'overlay',
    description,
    params: maParam(defaultPeriod),
    mt5Equivalent: 'Moving Average',
    calculate(ctx, params: IndicatorParams): IndicatorOutput {
      const period = Math.max(1, Math.round(num(params, 'period', defaultPeriod)));
      const src = str(params, 'source', 'close');
      const values = sourceSeries(ctx.candles, src as never);
      const line = fn(values, ctx.candles, period);
      return {
        series: [makeSeries(ctx.candles, line, { id, label: `${shortName} ${period}`, color })],
        values: { value: lastNumber(line) },
      };
    },
  };
}

export const smaIndicator = simpleMA(
  'sma', 'Simple Moving Average', 'SMA', 20, PALETTE.cyan,
  (v, _c, p) => sma(v, p),
  'Arithmetic mean of the last N prices. Baseline for trend and mean-reversion work.',
);

export const emaIndicator = simpleMA(
  'ema', 'Exponential Moving Average', 'EMA', 21, PALETTE.blue,
  (v, _c, p) => ema(v, p),
  'Exponential weighting that reacts faster than SMA. Validated against MT5 Moving Average (mode: Exponential).',
);

export const wmaIndicator = simpleMA(
  'wma', 'Weighted Moving Average', 'WMA', 20, PALETTE.violet,
  (v, _c, p) => wma(v, p),
  'Linearly weighted average with the newest bar weighted highest.',
);

export const smmaIndicator = simpleMA(
  'smma', 'Smoothed Moving Average', 'SMMA', 20, PALETTE.teal,
  (v, _c, p) => rma(v, p),
  "Wilder's smoothing — identical to MT5 Moving Average (mode: Smoothed).",
);

export const demaIndicator = simpleMA(
  'dema', 'Double Exponential MA', 'DEMA', 21, PALETTE.amber,
  (v, _c, p) => dema(v, p),
  'Double-smoothed EMA that reduces lag while keeping responsiveness.',
);

export const temaIndicator = simpleMA(
  'tema', 'Triple Exponential MA', 'TEMA', 21, PALETTE.orange,
  (v, _c, p) => tema(v, p),
  'Triple-smoothed EMA — the lowest-lag classic moving average.',
);

export const hmaIndicator = simpleMA(
  'hma', 'Hull Moving Average', 'HMA', 16, PALETTE.pink,
  (v, _c, p) => hma(v, p),
  'Hull MA: fast and smooth, built from weighted averages and a square-root smoother.',
);

export const kamaIndicator: IndicatorDef = {
  id: 'kama',
  name: 'Kaufman Adaptive MA',
  shortName: 'KAMA',
  category: 'trend',
  placement: 'overlay',
  description: 'Adaptive moving average whose smoothing constant follows the efficiency ratio.',
  params: [
    { key: 'period', label: 'Length', type: 'number', default: 10, min: 2, max: 200, step: 1 },
    { key: 'fast', label: 'Fast', type: 'number', default: 2, min: 1, max: 50, step: 1 },
    { key: 'slow', label: 'Slow', type: 'number', default: 30, min: 2, max: 200, step: 1 },
    { key: 'source', label: 'Source', type: 'source', default: 'close', options: SOURCE_OPTIONS },
  ],
  calculate(ctx, params) {
    const period = Math.round(num(params, 'period', 10));
    const line = kama(sourceSeries(ctx.candles, str(params, 'source', 'close') as never), period, num(params, 'fast', 2), num(params, 'slow', 30));
    return { series: [makeSeries(ctx.candles, line, { id: 'kama', label: 'KAMA', color: PALETTE.lime })], values: { value: lastNumber(line) } };
  },
};

export const zlemaIndicator = simpleMA(
  'zlema', 'Zero-Lag EMA', 'ZLEMA', 21, PALETTE.sky,
  (v, _c, p) => zlema(v, p),
  'Lag-compensated EMA using double the price difference over half the period.',
);

export const vwmaIndicator: IndicatorDef = {
  id: 'vwma',
  name: 'Volume Weighted MA',
  shortName: 'VWMA',
  category: 'volume',
  placement: 'overlay',
  description: 'Moving average weighted by traded volume.',
  params: [
    { key: 'period', label: 'Length', type: 'number', default: 20, min: 2, max: 500, step: 1 },
    { key: 'source', label: 'Source', type: 'source', default: 'close', options: SOURCE_OPTIONS },
  ],
  calculate(ctx, params) {
    const period = Math.round(num(params, 'period', 20));
    const line = vwma(sourceSeries(ctx.candles, str(params, 'source', 'close') as never), ctx.candles.map((c) => c.volume), period);
    return { series: [makeSeries(ctx.candles, line, { id: 'vwma', label: `VWMA ${period}`, color: PALETTE.slate })], values: { value: lastNumber(line) } };
  },
};

export const envelopesIndicator: IndicatorDef = {
  id: 'envelopes',
  name: 'Envelopes',
  shortName: 'ENV',
  category: 'volatility',
  placement: 'overlay',
  description: 'Moving average with upper/lower bands offset by a fixed percentage (MT5 Envelopes parity).',
  params: [
    { key: 'period', label: 'Length', type: 'number', default: 14, min: 2, max: 500, step: 1 },
    { key: 'percent', label: 'Deviation %', type: 'number', default: 0.5, min: 0.01, max: 20, step: 0.05 },
    { key: 'source', label: 'Source', type: 'source', default: 'close', options: SOURCE_OPTIONS },
  ],
  mt5Equivalent: 'Envelopes',
  calculate(ctx, params) {
    const period = Math.round(num(params, 'period', 14));
    const pct = num(params, 'percent', 0.5) / 100;
    const mid = sma(sourceSeries(ctx.candles, str(params, 'source', 'close') as never), period);
    const upper = mid.map((v) => (v === null ? null : v * (1 + pct)));
    const lower = mid.map((v) => (v === null ? null : v * (1 - pct)));
    return {
      series: [
        makeSeries(ctx.candles, upper, { id: 'env-u', label: 'Upper', color: PALETTE.rose }),
        makeSeries(ctx.candles, mid, { id: 'env-m', label: 'Basis', color: PALETTE.slate }),
        makeSeries(ctx.candles, lower, { id: 'env-l', label: 'Lower', color: PALETTE.green }),
      ],
      values: { upper: lastNumber(upper), basis: lastNumber(mid), lower: lastNumber(lower) },
    };
  },
};

/** Multi-MA ribbon: a single visual for the classic 9/21/50/200 stack. */
export const maRibbonIndicator: IndicatorDef = {
  id: 'ma-ribbon',
  name: 'MA Ribbon (9/21/50/200)',
  shortName: 'RIBBON',
  category: 'trend',
  placement: 'overlay',
  description: 'Four EMAs stacked to read trend alignment at a glance.',
  params: [
    { key: 'source', label: 'Source', type: 'source', default: 'close', options: SOURCE_OPTIONS },
  ],
  calculate(ctx, params) {
    const src = sourceSeries(ctx.candles, str(params, 'source', 'close') as never);
    const specs: Array<[number, string]> = [[9, PALETTE.cyan], [21, PALETTE.blue], [50, PALETTE.violet], [200, PALETTE.amber]];
    const series = specs.map(([p, color]) =>
      makeSeries(ctx.candles, ema(src, p), { id: `ribbon-${p}`, label: `EMA ${p}`, color, lineWidth: 1 }),
    );
    return {
      series,
      values: {
        ema9: lastNumber(series[0].data.map((d) => d.value)),
        ema21: lastNumber(series[1].data.map((d) => d.value)),
        ema50: lastNumber(series[2].data.map((d) => d.value)),
        ema200: lastNumber(series[3].data.map((d) => d.value)),
      },
    };
  },
};

export const MOVING_AVERAGE_INDICATORS: IndicatorDef[] = [
  smaIndicator, emaIndicator, wmaIndicator, smmaIndicator, demaIndicator, temaIndicator,
  hmaIndicator, kamaIndicator, zlemaIndicator, vwmaIndicator, envelopesIndicator, maRibbonIndicator,
];
