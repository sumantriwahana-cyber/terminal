import type { IndicatorDef, IndicatorOutput, IndicatorParams } from './types';
import type { Nullable } from './math';
import {
  atr, clamp, ema, highest, lastNumber, lowest, rma, sma, trueRange, sum,
} from './math';
import { makeSeries, PALETTE, SOURCE_OPTIONS, num, sourceSeries, str } from './helpers';

function paneSeries(ctx: { candles: import('@/types/market').Candle[] }, values: Nullable, id: string, label: string, color: string, style: 'line' | 'histogram' = 'line') {
  return makeSeries(ctx.candles, values, { id, label, color, pane: 'pane', style });
}

// ── RSI ──────────────────────────────────────────────────────────────────────
export const rsiIndicator: IndicatorDef = {
  id: 'rsi',
  name: 'Relative Strength Index',
  shortName: 'RSI',
  category: 'momentum',
  placement: 'pane',
  description: 'Normalised momentum oscillator (0–100). MT5-parity Wilder smoothing.',
  mt5Equivalent: 'RSI',
  params: [
    { key: 'period', label: 'Length', type: 'number', default: 14, min: 2, max: 100, step: 1 },
    { key: 'source', label: 'Source', type: 'source', default: 'close', options: SOURCE_OPTIONS },
  ],
  calculate(ctx, params) {
    const period = Math.round(num(params, 'period', 14));
    const src = sourceSeries(ctx.candles, str(params, 'source', 'close') as never);
    const gains: Nullable = src.map((v, i) => (i === 0 ? null : Math.max(0, v - src[i - 1])));
    const losses: Nullable = src.map((v, i) => (i === 0 ? null : Math.max(0, src[i - 1] - v)));
    const avgGain = rma(gains, period);
    const avgLoss = rma(losses, period);
    const rsi: Nullable = src.map((_, i) => {
      const g = avgGain[i];
      const l = avgLoss[i];
      if (g === null || l === null) return null;
      if (l === 0) return 100;
      return 100 - 100 / (1 + g / l);
    });
    return {
      series: [paneSeries(ctx, rsi, 'rsi', `RSI ${period}`, PALETTE.violet)],
      levels: [
        { price: 70, label: '70', color: PALETTE.rose, style: 'dashed' },
        { price: 50, label: '50', color: PALETTE.slate, style: 'dotted' },
        { price: 30, label: '30', color: PALETTE.green, style: 'dashed' },
      ],
      values: { rsi: lastNumber(rsi) },
    };
  },
};

// ── Stochastic ───────────────────────────────────────────────────────────────
export const stochasticIndicator: IndicatorDef = {
  id: 'stochastic',
  name: 'Stochastic Oscillator',
  shortName: 'STOCH',
  category: 'momentum',
  placement: 'pane',
  description: 'Position of close within the recent range, with %K/%D smoothing.',
  mt5Equivalent: 'Stochastic Oscillator',
  params: [
    { key: 'kPeriod', label: '%K Length', type: 'number', default: 14, min: 1, max: 200, step: 1 },
    { key: 'dPeriod', label: '%D Length', type: 'number', default: 3, min: 1, max: 50, step: 1 },
    { key: 'slowing', label: 'Slowing', type: 'number', default: 3, min: 1, max: 50, step: 1 },
  ],
  calculate(ctx, params) {
    const kPeriod = Math.round(num(params, 'kPeriod', 14));
    const dPeriod = Math.round(num(params, 'dPeriod', 3));
    const slowing = Math.round(num(params, 'slowing', 3));
    const closes = ctx.candles.map((c) => c.close);
    const hh = highest(ctx.candles.map((c) => c.high), kPeriod);
    const ll = lowest(ctx.candles.map((c) => c.low), kPeriod);
    const raw: Nullable = closes.map((c, i) => {
      if (hh[i] === null || ll[i] === null) return null;
      const span = (hh[i] as number) - (ll[i] as number);
      return span === 0 ? 50 : ((c - (ll[i] as number)) / span) * 100;
    });
    const k = sma(raw, slowing);
    const d = sma(k, dPeriod);
    return {
      series: [
        paneSeries(ctx, k, 'stoch-k', '%K', PALETTE.cyan),
        paneSeries(ctx, d, 'stoch-d', '%D', PALETTE.orange),
      ],
      levels: [
        { price: 80, label: '80', color: PALETTE.rose, style: 'dashed' },
        { price: 20, label: '20', color: PALETTE.green, style: 'dashed' },
      ],
      values: { k: lastNumber(k), d: lastNumber(d) },
    };
  },
};

// ── Stochastic RSI ───────────────────────────────────────────────────────────
export const stochRsiIndicator: IndicatorDef = {
  id: 'stoch-rsi',
  name: 'Stochastic RSI',
  shortName: 'StochRSI',
  category: 'momentum',
  placement: 'pane',
  description: 'Stochastic transform of RSI — highly sensitive momentum gauge.',
  params: [
    { key: 'period', label: 'RSI Length', type: 'number', default: 14, min: 2, max: 100, step: 1 },
    { key: 'stochPeriod', label: 'Stoch Length', type: 'number', default: 14, min: 2, max: 100, step: 1 },
    { key: 'kPeriod', label: '%K Smooth', type: 'number', default: 3, min: 1, max: 20, step: 1 },
    { key: 'dPeriod', label: '%D Smooth', type: 'number', default: 3, min: 1, max: 20, step: 1 },
  ],
  calculate(ctx, params) {
    const period = Math.round(num(params, 'period', 14));
    const stochPeriod = Math.round(num(params, 'stochPeriod', 14));
    const closes = ctx.candles.map((c) => c.close);
    const changes: Nullable = closes.map((v, i) => (i === 0 ? null : v - closes[i - 1]));
    const gains = changes.map((c) => (c === null ? null : Math.max(0, c)));
    const losses = changes.map((c) => (c === null ? null : Math.max(0, -c)));
    const ag = rma(gains, period);
    const al = rma(losses, period);
    const rsi: number[] = closes.map((_, i) => {
      const g = ag[i];
      const l = al[i];
      if (g === null || l === null) return NaN;
      return l === 0 ? 100 : 100 - 100 / (1 + g / l);
    });
    const hh = highest(rsi.map((v) => (Number.isFinite(v) ? v : 0)), stochPeriod);
    const ll = lowest(rsi.map((v) => (Number.isFinite(v) ? v : 0)), stochPeriod);
    const raw: Nullable = rsi.map((v, i) => {
      if (!Number.isFinite(v) || hh[i] === null || ll[i] === null) return null;
      const span = (hh[i] as number) - (ll[i] as number);
      return span === 0 ? 50 : ((v - (ll[i] as number)) / span) * 100;
    });
    const k = sma(sma(raw, Math.round(num(params, 'kPeriod', 3))), 3);
    const d = sma(k, Math.round(num(params, 'dPeriod', 3)));
    return {
      series: [
        paneSeries(ctx, k, 'srsi-k', 'StochRSI %K', PALETTE.cyan),
        paneSeries(ctx, d, 'srsi-d', 'StochRSI %D', PALETTE.amber),
      ],
      levels: [
        { price: 80, label: '80', color: PALETTE.rose, style: 'dashed' },
        { price: 20, label: '20', color: PALETTE.green, style: 'dashed' },
      ],
      values: { k: lastNumber(k), d: lastNumber(d) },
    };
  },
};

// ── MACD ─────────────────────────────────────────────────────────────────────
export const macdIndicator: IndicatorDef = {
  id: 'macd',
  name: 'MACD',
  shortName: 'MACD',
  category: 'momentum',
  placement: 'pane',
  description: 'Moving Average Convergence Divergence with histogram.',
  mt5Equivalent: 'MACD',
  params: [
    { key: 'fast', label: 'Fast', type: 'number', default: 12, min: 1, max: 200, step: 1 },
    { key: 'slow', label: 'Slow', type: 'number', default: 26, min: 2, max: 400, step: 1 },
    { key: 'signal', label: 'Signal', type: 'number', default: 9, min: 1, max: 100, step: 1 },
    { key: 'source', label: 'Source', type: 'source', default: 'close', options: SOURCE_OPTIONS },
  ],
  calculate(ctx, params) {
    const fast = Math.round(num(params, 'fast', 12));
    const slow = Math.round(num(params, 'slow', 26));
    const signalPeriod = Math.round(num(params, 'signal', 9));
    const src = sourceSeries(ctx.candles, str(params, 'source', 'close') as never);
    const emaFast = ema(src, fast);
    const emaSlow = ema(src, slow);
    const macd: Nullable = src.map((_, i) =>
      emaFast[i] === null || emaSlow[i] === null ? null : (emaFast[i] as number) - (emaSlow[i] as number),
    );
    const signal = ema(macd, signalPeriod);
    const hist: Nullable = macd.map((v, i) => (v === null || signal[i] === null ? null : v - (signal[i] as number)));
    return {
      series: [
        paneSeries(ctx, hist, 'macd-hist', 'Histogram', PALETTE.slate, 'histogram'),
        paneSeries(ctx, macd, 'macd-line', `MACD ${fast},${slow}`, PALETTE.cyan),
        paneSeries(ctx, signal, 'macd-signal', `Signal ${signalPeriod}`, PALETTE.orange),
      ],
      levels: [{ price: 0, label: '0', color: PALETTE.slate, style: 'dotted' }],
      values: { macd: lastNumber(macd), signal: lastNumber(signal), histogram: lastNumber(hist) },
    };
  },
};

// ── CCI ──────────────────────────────────────────────────────────────────────
export const cciIndicator: IndicatorDef = {
  id: 'cci',
  name: 'Commodity Channel Index',
  shortName: 'CCI',
  category: 'momentum',
  placement: 'pane',
  description: 'Deviation of typical price from its mean, scaled by mean absolute deviation.',
  mt5Equivalent: 'CCI',
  params: [{ key: 'period', label: 'Length', type: 'number', default: 20, min: 2, max: 200, step: 1 }],
  calculate(ctx, params) {
    const period = Math.round(num(params, 'period', 20));
    const tp = ctx.candles.map((c) => (c.high + c.low + c.close) / 3);
    const mean = sma(tp, period);
    const cci: Nullable = tp.map((v, i) => {
      const m = mean[i];
      if (m === null) return null;
      let dev = 0;
      for (let j = 0; j < period; j++) dev += Math.abs(tp[i - j] - m);
      const meanDev = dev / period;
      return meanDev === 0 ? 0 : (v - m) / (0.015 * meanDev);
    });
    return {
      series: [paneSeries(ctx, cci, 'cci', `CCI ${period}`, PALETTE.pink)],
      levels: [
        { price: 100, label: '+100', color: PALETTE.rose, style: 'dashed' },
        { price: 0, label: '0', color: PALETTE.slate, style: 'dotted' },
        { price: -100, label: '-100', color: PALETTE.green, style: 'dashed' },
      ],
      values: { cci: lastNumber(cci) },
    };
  },
};

// ── Momentum / ROC / WPR ─────────────────────────────────────────────────────
export const momentumIndicator: IndicatorDef = {
  id: 'momentum',
  name: 'Momentum',
  shortName: 'MOM',
  category: 'momentum',
  placement: 'pane',
  description: 'Absolute price change over N bars.',
  mt5Equivalent: 'Momentum',
  params: [
    { key: 'period', label: 'Length', type: 'number', default: 14, min: 1, max: 200, step: 1 },
    { key: 'source', label: 'Source', type: 'source', default: 'close', options: SOURCE_OPTIONS },
  ],
  calculate(ctx, params) {
    const period = Math.round(num(params, 'period', 14));
    const src = sourceSeries(ctx.candles, str(params, 'source', 'close') as never);
    const mom: Nullable = src.map((v, i) => (i < period ? null : v - src[i - period]));
    return { series: [paneSeries(ctx, mom, 'momentum', `Momentum ${period}`, PALETTE.teal)], levels: [{ price: 0, label: '0', color: PALETTE.slate, style: 'dotted' }], values: { momentum: lastNumber(mom) } };
  },
};

export const rocIndicator: IndicatorDef = {
  id: 'roc',
  name: 'Rate of Change',
  shortName: 'ROC',
  category: 'momentum',
  placement: 'pane',
  description: 'Percentage change over N bars.',
  mt5Equivalent: 'ROC',
  params: [
    { key: 'period', label: 'Length', type: 'number', default: 12, min: 1, max: 200, step: 1 },
    { key: 'source', label: 'Source', type: 'source', default: 'close', options: SOURCE_OPTIONS },
  ],
  calculate(ctx, params) {
    const period = Math.round(num(params, 'period', 12));
    const src = sourceSeries(ctx.candles, str(params, 'source', 'close') as never);
    const roc: Nullable = src.map((v, i) => {
      if (i < period) return null;
      const prev = src[i - period];
      return prev === 0 ? null : ((v - prev) / prev) * 100;
    });
    return { series: [paneSeries(ctx, roc, 'roc', `ROC ${period}`, PALETTE.sky)], levels: [{ price: 0, label: '0', color: PALETTE.slate, style: 'dotted' }], values: { roc: lastNumber(roc) } };
  },
};

export const wprIndicator: IndicatorDef = {
  id: 'wpr',
  name: 'Williams %R',
  shortName: 'WPR',
  category: 'momentum',
  placement: 'pane',
  description: 'Inverted stochastic measuring proximity to the period high (-100…0).',
  mt5Equivalent: 'Williams’ Percent Range',
  params: [{ key: 'period', label: 'Length', type: 'number', default: 14, min: 2, max: 200, step: 1 }],
  calculate(ctx, params) {
    const period = Math.round(num(params, 'period', 14));
    const hh = highest(ctx.candles.map((c) => c.high), period);
    const ll = lowest(ctx.candles.map((c) => c.low), period);
    const wpr: Nullable = ctx.candles.map((c, i) => {
      if (hh[i] === null || ll[i] === null) return null;
      const span = (hh[i] as number) - (ll[i] as number);
      return span === 0 ? -50 : (-100 * ((hh[i] as number) - c.close)) / span;
    });
    return {
      series: [paneSeries(ctx, wpr, 'wpr', `WPR ${period}`, PALETTE.amber)],
      levels: [
        { price: -20, label: '-20', color: PALETTE.rose, style: 'dashed' },
        { price: -80, label: '-80', color: PALETTE.green, style: 'dashed' },
      ],
      values: { wpr: lastNumber(wpr) },
    };
  },
};

// ── Awesome / Accelerator ────────────────────────────────────────────────────
export const aoIndicator: IndicatorDef = {
  id: 'ao',
  name: 'Awesome Oscillator',
  shortName: 'AO',
  category: 'momentum',
  placement: 'pane',
  description: 'Difference between 5 and 34 period SMAs of the median price.',
  mt5Equivalent: 'Awesome Oscillator',
  params: [
    { key: 'fast', label: 'Fast', type: 'number', default: 5, min: 1, max: 100, step: 1 },
    { key: 'slow', label: 'Slow', type: 'number', default: 34, min: 2, max: 300, step: 1 },
  ],
  calculate(ctx, params) {
    const median = ctx.candles.map((c) => (c.high + c.low) / 2);
    const fast = sma(median, Math.round(num(params, 'fast', 5)));
    const slow = sma(median, Math.round(num(params, 'slow', 34)));
    const ao: Nullable = median.map((_, i) => (fast[i] === null || slow[i] === null ? null : (fast[i] as number) - (slow[i] as number)));
    return { series: [paneSeries(ctx, ao, 'ao', 'AO', PALETTE.green, 'histogram')], levels: [{ price: 0, label: '0', color: PALETTE.slate, style: 'dotted' }], values: { ao: lastNumber(ao) } };
  },
};

export const acIndicator: IndicatorDef = {
  id: 'ac',
  name: 'Accelerator Oscillator',
  shortName: 'AC',
  category: 'momentum',
  placement: 'pane',
  description: 'AO minus its 5-period SMA — measures acceleration of momentum.',
  mt5Equivalent: 'Accelerator Oscillator',
  params: [],
  calculate(ctx) {
    const median = ctx.candles.map((c) => (c.high + c.low) / 2);
    const fast = sma(median, 5);
    const slow = sma(median, 34);
    const ao: Nullable = median.map((_, i) => (fast[i] === null || slow[i] === null ? null : (fast[i] as number) - (slow[i] as number)));
    const aoSma = sma(ao, 5);
    const ac: Nullable = ao.map((v, i) => (v === null || aoSma[i] === null ? null : v - (aoSma[i] as number)));
    return { series: [paneSeries(ctx, ac, 'ac', 'AC', PALETTE.orange, 'histogram')], levels: [{ price: 0, label: '0', color: PALETTE.slate, style: 'dotted' }], values: { ac: lastNumber(ac) } };
  },
};

// ── TSI / TRIX ───────────────────────────────────────────────────────────────
export const tsiIndicator: IndicatorDef = {
  id: 'tsi',
  name: 'True Strength Index',
  shortName: 'TSI',
  category: 'momentum',
  placement: 'pane',
  description: 'Double-smoothed momentum normalised by double-smoothed absolute momentum.',
  params: [
    { key: 'long', label: 'Long', type: 'number', default: 25, min: 2, max: 200, step: 1 },
    { key: 'short', label: 'Short', type: 'number', default: 13, min: 1, max: 100, step: 1 },
    { key: 'signal', label: 'Signal', type: 'number', default: 13, min: 1, max: 100, step: 1 },
  ],
  calculate(ctx, params) {
    const long = Math.round(num(params, 'long', 25));
    const short = Math.round(num(params, 'short', 13));
    const closes = ctx.candles.map((c) => c.close);
    const mom: Nullable = closes.map((v, i) => (i === 0 ? null : v - closes[i - 1]));
    const absMom: Nullable = mom.map((v) => (v === null ? null : Math.abs(v)));
    const smooth1 = ema(ema(mom, long), short);
    const smooth2 = ema(ema(absMom, long), short);
    const tsi: Nullable = smooth1.map((v, i) => (v === null || smooth2[i] === null || smooth2[i] === 0 ? null : (v / (smooth2[i] as number)) * 100));
    const signal = ema(tsi, Math.round(num(params, 'signal', 13)));
    return {
      series: [paneSeries(ctx, tsi, 'tsi', 'TSI', PALETTE.cyan), paneSeries(ctx, signal, 'tsi-signal', 'Signal', PALETTE.orange)],
      levels: [{ price: 0, label: '0', color: PALETTE.slate, style: 'dotted' }],
      values: { tsi: lastNumber(tsi), signal: lastNumber(signal) },
    };
  },
};

export const trixIndicator: IndicatorDef = {
  id: 'trix',
  name: 'TRIX',
  shortName: 'TRIX',
  category: 'momentum',
  placement: 'pane',
  description: 'Rate of change of a triple-smoothed EMA — filters noise aggressively.',
  mt5Equivalent: 'TRIX',
  params: [{ key: 'period', label: 'Length', type: 'number', default: 15, min: 2, max: 200, step: 1 }],
  calculate(ctx, params) {
    const period = Math.round(num(params, 'period', 15));
    const closes = ctx.candles.map((c) => c.close);
    const e1 = ema(closes, period);
    const e2 = ema(e1, period);
    const e3 = ema(e2, period);
    const trix: Nullable = e3.map((v, i) => {
      const prev = e3[i - 1];
      if (v === null || prev === null || prev === undefined) return null;
      return prev === 0 ? null : ((v - prev) / prev) * 100;
    });
    return { series: [paneSeries(ctx, trix, 'trix', `TRIX ${period}`, PALETTE.violet)], levels: [{ price: 0, label: '0', color: PALETTE.slate, style: 'dotted' }], values: { trix: lastNumber(trix) } };
  },
};

// ── Fisher Transform ─────────────────────────────────────────────────────────
export const fisherIndicator: IndicatorDef = {
  id: 'fisher',
  name: 'Fisher Transform',
  shortName: 'FISHER',
  category: 'momentum',
  placement: 'pane',
  description: 'Converts price into a near-Gaussian distribution to sharpen turning points.',
  params: [{ key: 'period', label: 'Length', type: 'number', default: 9, min: 2, max: 100, step: 1 }],
  calculate(ctx, params) {
    const period = Math.round(num(params, 'period', 9));
    const median = ctx.candles.map((c) => (c.high + c.low) / 2);
    const hh = highest(median, period);
    const ll = lowest(median, period);
    let value = 0;
    let fish = 0;
    const fisher: Nullable = median.map((m, i) => {
      if (hh[i] === null || ll[i] === null) return null;
      const span = (hh[i] as number) - (ll[i] as number);
      const x = span === 0 ? 0 : (2 * ((m - (ll[i] as number)) / span) - 1) * 0.999;
      value = 0.66 * x + 0.67 * value;
      const clamped = clamp(value, -0.999, 0.999);
      fish = 0.5 * Math.log((1 + clamped) / (1 - clamped)) + 0.5 * fish;
      return fish;
    });
    const trigger = fisher.map((v, i) => (i === 0 ? null : fisher[i - 1]));
    return {
      series: [paneSeries(ctx, fisher, 'fisher', 'Fisher', PALETTE.pink), paneSeries(ctx, trigger, 'fisher-trigger', 'Trigger', PALETTE.slate)],
      levels: [{ price: 0, label: '0', color: PALETTE.slate, style: 'dotted' }],
      values: { fisher: lastNumber(fisher), trigger: lastNumber(trigger) },
    };
  },
};

// ── Ultimate Oscillator ──────────────────────────────────────────────────────
export const ultimateOscillatorIndicator: IndicatorDef = {
  id: 'uo',
  name: 'Ultimate Oscillator',
  shortName: 'UO',
  category: 'momentum',
  placement: 'pane',
  description: 'Weighted blend of three timeframes of buying pressure.',
  params: [
    { key: 'fast', label: 'Fast', type: 'number', default: 7, min: 2, max: 50, step: 1 },
    { key: 'mid', label: 'Mid', type: 'number', default: 14, min: 3, max: 100, step: 1 },
    { key: 'slow', label: 'Slow', type: 'number', default: 28, min: 4, max: 200, step: 1 },
  ],
  calculate(ctx, params) {
    const fast = Math.round(num(params, 'fast', 7));
    const mid = Math.round(num(params, 'mid', 14));
    const slow = Math.round(num(params, 'slow', 28));
    const tr = trueRange(ctx.candles);
    const bp = ctx.candles.map((c, i) => {
      const prevClose = i === 0 ? c.close : ctx.candles[i - 1].close;
      return c.close - Math.min(c.low, prevClose);
    });
    const avg = (arr: number[], period: number) => sum(arr, period).map((v, i) => (v === null ? null : v / period));
    const bpF = avg(bp, fast);
    const bpM = avg(bp, mid);
    const bpS = avg(bp, slow);
    const trF = avg(tr, fast);
    const trM = avg(tr, mid);
    const trS = avg(tr, slow);
    const uo: Nullable = bpF.map((_, i) => {
      if ([bpF[i], bpM[i], bpS[i], trF[i], trM[i], trS[i]].some((v) => v === null || v === 0)) return null;
      return 100 * ((4 * (bpF[i] as number)) / (trF[i] as number) + (2 * (bpM[i] as number)) / (trM[i] as number) + (bpS[i] as number) / (trS[i] as number)) / 7;
    });
    return {
      series: [paneSeries(ctx, uo, 'uo', 'UO', PALETTE.lime)],
      levels: [
        { price: 70, label: '70', color: PALETTE.rose, style: 'dashed' },
        { price: 30, label: '30', color: PALETTE.green, style: 'dashed' },
      ],
      values: { uo: lastNumber(uo) },
    };
  },
};

// ── PPO / DPO ────────────────────────────────────────────────────────────────
export const ppoIndicator: IndicatorDef = {
  id: 'ppo',
  name: 'Percentage Price Oscillator',
  shortName: 'PPO',
  category: 'momentum',
  placement: 'pane',
  description: 'MACD expressed as a percentage of the slow EMA — comparable across instruments.',
  params: [
    { key: 'fast', label: 'Fast', type: 'number', default: 12, min: 1, max: 200, step: 1 },
    { key: 'slow', label: 'Slow', type: 'number', default: 26, min: 2, max: 400, step: 1 },
    { key: 'signal', label: 'Signal', type: 'number', default: 9, min: 1, max: 100, step: 1 },
  ],
  calculate(ctx, params) {
    const closes = ctx.candles.map((c) => c.close);
    const fastE = ema(closes, Math.round(num(params, 'fast', 12)));
    const slowE = ema(closes, Math.round(num(params, 'slow', 26)));
    const ppo: Nullable = closes.map((_, i) => {
      if (fastE[i] === null || slowE[i] === null || slowE[i] === 0) return null;
      return ((fastE[i] as number) - (slowE[i] as number)) / (slowE[i] as number) * 100;
    });
    const signal = ema(ppo, Math.round(num(params, 'signal', 9)));
    const hist: Nullable = ppo.map((v, i) => (v === null || signal[i] === null ? null : v - (signal[i] as number)));
    return {
      series: [
        paneSeries(ctx, hist, 'ppo-hist', 'Histogram', PALETTE.slate, 'histogram'),
        paneSeries(ctx, ppo, 'ppo', 'PPO', PALETTE.cyan),
        paneSeries(ctx, signal, 'ppo-signal', 'Signal', PALETTE.orange),
      ],
      levels: [{ price: 0, label: '0', color: PALETTE.slate, style: 'dotted' }],
      values: { ppo: lastNumber(ppo), signal: lastNumber(signal) },
    };
  },
};

export const dpoIndicator: IndicatorDef = {
  id: 'dpo',
  name: 'Detrended Price Oscillator',
  shortName: 'DPO',
  category: 'momentum',
  placement: 'pane',
  description: 'Removes the trend by comparing price to a displaced SMA — isolates cycles.',
  params: [{ key: 'period', label: 'Length', type: 'number', default: 21, min: 3, max: 200, step: 1 }],
  calculate(ctx, params) {
    const period = Math.round(num(params, 'period', 21));
    const closes = ctx.candles.map((c) => c.close);
    const shift = Math.floor(period / 2) + 1;
    const smaVals = sma(closes, period);
    const dpo: Nullable = closes.map((v, i) => {
      const s = smaVals[i - shift];
      return s === undefined || s === null ? null : v - s;
    });
    return { series: [paneSeries(ctx, dpo, 'dpo', `DPO ${period}`, PALETTE.violet)], levels: [{ price: 0, label: '0', color: PALETTE.slate, style: 'dotted' }], values: { dpo: lastNumber(dpo) } };
  },
};

// ── MT5 extras: DeMarker, RVI, Force Index, Bears/Bulls Power ────────────────
export const demarkerIndicator: IndicatorDef = {
  id: 'demarker',
  name: 'DeMarker',
  shortName: 'DeM',
  category: 'mt5',
  placement: 'pane',
  description: 'Measures demand by comparing highs/lows with the previous bar (MT5 DeMarker).',
  mt5Equivalent: 'DeMarker',
  params: [{ key: 'period', label: 'Length', type: 'number', default: 14, min: 2, max: 200, step: 1 }],
  calculate(ctx, params) {
    const period = Math.round(num(params, 'period', 14));
    const deMax: Nullable = ctx.candles.map((c, i) => (i === 0 ? null : Math.max(0, c.high - ctx.candles[i - 1].high)));
    const deMin: Nullable = ctx.candles.map((c, i) => (i === 0 ? null : Math.max(0, ctx.candles[i - 1].low - c.low)));
    const smaMax = sma(deMax, period);
    const smaMin = sma(deMin, period);
    const dem: Nullable = deMax.map((_, i) => {
      if (smaMax[i] === null || smaMin[i] === null) return null;
      const denom = (smaMax[i] as number) + (smaMin[i] as number);
      return denom === 0 ? 0.5 : (smaMax[i] as number) / denom;
    });
    return {
      series: [paneSeries(ctx, dem, 'demarker', `DeMarker ${period}`, PALETTE.teal)],
      levels: [
        { price: 0.7, label: '0.7', color: PALETTE.rose, style: 'dashed' },
        { price: 0.3, label: '0.3', color: PALETTE.green, style: 'dashed' },
      ],
      values: { demarker: lastNumber(dem) },
    };
  },
};

export const rviIndicator: IndicatorDef = {
  id: 'rvi',
  name: 'Relative Vigor Index',
  shortName: 'RVI',
  category: 'mt5',
  placement: 'pane',
  description: 'Close-open strength relative to the bar range, smoothed (MT5 RVI).',
  mt5Equivalent: 'RVI',
  params: [{ key: 'period', label: 'Length', type: 'number', default: 10, min: 2, max: 200, step: 1 }],
  calculate(ctx, params) {
    const period = Math.round(num(params, 'period', 10));
    const numerator: Nullable = ctx.candles.map((c) => c.close - c.open);
    const denominator: Nullable = ctx.candles.map((c) => c.high - c.low);
    const numS = sma(numerator, period);
    const denS = sma(denominator, period);
    const rvi: Nullable = numS.map((v, i) => (v === null || denS[i] === null || denS[i] === 0 ? null : v / (denS[i] as number)));
    const signal = sma(rvi, 4);
    return {
      series: [paneSeries(ctx, rvi, 'rvi', 'RVI', PALETTE.cyan), paneSeries(ctx, signal, 'rvi-signal', 'Signal', PALETTE.orange)],
      levels: [{ price: 0, label: '0', color: PALETTE.slate, style: 'dotted' }],
      values: { rvi: lastNumber(rvi), signal: lastNumber(signal) },
    };
  },
};

export const forceIndexIndicator: IndicatorDef = {
  id: 'force-index',
  name: 'Force Index',
  shortName: 'FORCE',
  category: 'mt5',
  placement: 'pane',
  description: 'Elder’s price change multiplied by volume, EMA smoothed (MT5 Force Index).',
  mt5Equivalent: 'Force Index',
  params: [
    { key: 'period', label: 'Length', type: 'number', default: 13, min: 2, max: 200, step: 1 },
    { key: 'method', label: 'Smoothing', type: 'select', default: 'ema', options: [{ value: 'ema', label: 'EMA' }, { value: 'sma', label: 'SMA' }] },
  ],
  calculate(ctx, params) {
    const period = Math.round(num(params, 'period', 13));
    const raw: Nullable = ctx.candles.map((c, i) => (i === 0 ? null : (c.close - ctx.candles[i - 1].close) * c.volume));
    const smooth = str(params, 'method', 'ema') === 'sma' ? sma(raw, period) : ema(raw, period);
    return { series: [paneSeries(ctx, smooth, 'force', `Force ${period}`, PALETTE.amber)], levels: [{ price: 0, label: '0', color: PALETTE.slate, style: 'dotted' }], values: { force: lastNumber(smooth) } };
  },
};

export const bearsPowerIndicator: IndicatorDef = {
  id: 'bears-power',
  name: 'Bears Power',
  shortName: 'BEARS',
  category: 'mt5',
  placement: 'pane',
  description: 'Low minus EMA(close) — seller pressure gauge (MT5 Bears Power).',
  mt5Equivalent: 'Bears Power',
  params: [{ key: 'period', label: 'Length', type: 'number', default: 13, min: 2, max: 200, step: 1 }],
  calculate(ctx, params) {
    const period = Math.round(num(params, 'period', 13));
    const emaClose = ema(ctx.candles.map((c) => c.close), period);
    const bears: Nullable = ctx.candles.map((c, i) => (emaClose[i] === null ? null : c.low - (emaClose[i] as number)));
    return { series: [paneSeries(ctx, bears, 'bears', 'Bears', PALETTE.rose, 'histogram')], levels: [{ price: 0, label: '0', color: PALETTE.slate, style: 'dotted' }], values: { bears: lastNumber(bears) } };
  },
};

export const bullsPowerIndicator: IndicatorDef = {
  id: 'bulls-power',
  name: 'Bulls Power',
  shortName: 'BULLS',
  category: 'mt5',
  placement: 'pane',
  description: 'High minus EMA(close) — buyer pressure gauge (MT5 Bulls Power).',
  mt5Equivalent: 'Bulls Power',
  params: [{ key: 'period', label: 'Length', type: 'number', default: 13, min: 2, max: 200, step: 1 }],
  calculate(ctx, params) {
    const period = Math.round(num(params, 'period', 13));
    const emaClose = ema(ctx.candles.map((c) => c.close), period);
    const bulls: Nullable = ctx.candles.map((c, i) => (emaClose[i] === null ? null : c.high - (emaClose[i] as number)));
    return { series: [paneSeries(ctx, bulls, 'bulls', 'Bulls', PALETTE.green, 'histogram')], levels: [{ price: 0, label: '0', color: PALETTE.slate, style: 'dotted' }], values: { bulls: lastNumber(bulls) } };
  },
};

export const MOMENTUM_INDICATORS: IndicatorDef[] = [
  rsiIndicator, stochasticIndicator, stochRsiIndicator, macdIndicator, cciIndicator,
  momentumIndicator, rocIndicator, wprIndicator, aoIndicator, acIndicator, tsiIndicator,
  trixIndicator, fisherIndicator, ultimateOscillatorIndicator, ppoIndicator, dpoIndicator,
  demarkerIndicator, rviIndicator, forceIndexIndicator, bearsPowerIndicator, bullsPowerIndicator,
];

// `atr` is re-exported for volatility-based filters used by scanner/backtest.
export { atr };
