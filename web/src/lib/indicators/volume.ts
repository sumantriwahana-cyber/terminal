import type { IndicatorDef, IndicatorOutput } from './types';
import type { Nullable } from './math';
import { ema, lastNumber, sma, sum } from './math';
import { makeSeries, PALETTE, num } from './helpers';

// ── Volume ───────────────────────────────────────────────────────────────────
export const volumeIndicator: IndicatorDef = {
  id: 'volume',
  name: 'Volume',
  shortName: 'VOL',
  category: 'volume',
  placement: 'pane',
  description: 'Per-bar traded volume, split by up/down candles.',
  mt5Equivalent: 'Volumes',
  params: [
    { key: 'maPeriod', label: 'MA Length', type: 'number', default: 20, min: 0, max: 200, step: 1 },
  ],
  calculate(ctx, params) {
    const upVol: Nullable = ctx.candles.map((c) => (c.close >= c.open ? c.volume : null));
    const downVol: Nullable = ctx.candles.map((c) => (c.close < c.open ? c.volume : null));
    const maPeriod = Math.round(num(params, 'maPeriod', 20));
    const ma = maPeriod > 0 ? sma(ctx.candles.map((c) => c.volume), maPeriod) : null;
    const series = [
      makeSeries(ctx.candles, upVol, { id: 'vol-up', label: 'Volume up', color: PALETTE.green, pane: 'pane', style: 'histogram' }),
      makeSeries(ctx.candles, downVol, { id: 'vol-down', label: 'Volume down', color: PALETTE.rose, pane: 'pane', style: 'histogram' }),
    ];
    if (ma) series.push(makeSeries(ctx.candles, ma, { id: 'vol-ma', label: `Vol MA ${maPeriod}`, color: PALETTE.amber, pane: 'pane', lineWidth: 1 }));
    const lastVol = ctx.candles[ctx.candles.length - 1]?.volume ?? null;
    const avg = ma ? lastNumber(ma) : null;
    return {
      series,
      values: { volume: lastVol, averageVolume: avg, relativeVolume: avg && lastVol ? lastVol / avg : null },
    };
  },
};

// ── OBV ──────────────────────────────────────────────────────────────────────
export const obvIndicator: IndicatorDef = {
  id: 'obv',
  name: 'On Balance Volume',
  shortName: 'OBV',
  category: 'volume',
  placement: 'pane',
  description: 'Cumulative signed volume — classic accumulation/distribution proxy.',
  mt5Equivalent: 'On Balance Volume',
  params: [],
  calculate(ctx) {
    let acc = 0;
    const obv = ctx.candles.map((c, i) => {
      if (i > 0) {
        const prev = ctx.candles[i - 1].close;
        if (c.close > prev) acc += c.volume;
        else if (c.close < prev) acc -= c.volume;
      }
      return acc;
    });
    return {
      series: [makeSeries(ctx.candles, obv, { id: 'obv', label: 'OBV', color: PALETTE.cyan, pane: 'pane' })],
      values: { obv: obv[obv.length - 1] ?? null },
    };
  },
};

// ── VWAP (session / rolling / anchored) ──────────────────────────────────────
export const vwapIndicator: IndicatorDef = {
  id: 'vwap',
  name: 'VWAP',
  shortName: 'VWAP',
  category: 'volume',
  placement: 'overlay',
  description: 'Volume-weighted average price. Session mode resets each UTC day; anchored mode resets every N bars.',
  params: [
    {
      key: 'mode', label: 'Mode', type: 'select', default: 'session',
      options: [{ value: 'session', label: 'Session (daily reset)' }, { value: 'anchored', label: 'Anchored' }],
    },
    { key: 'anchorBars', label: 'Anchor bars back', type: 'number', default: 100, min: 5, max: 2000, step: 5 },
  ],
  calculate(ctx, params) {
    const mode = String(params.mode ?? 'session');
    const anchorBars = Math.round(num(params, 'anchorBars', 100));
    const lastIdx = ctx.candles.length - 1;
    const startIdx = mode === 'anchored' ? Math.max(0, ctx.candles.length - anchorBars) : 0;
    const values: Nullable = new Array(ctx.candles.length).fill(null);
    let cumPV = 0;
    let cumV = 0;
    let currentDay = -1;
    for (let i = 0; i < ctx.candles.length; i++) {
      const c = ctx.candles[i];
      const day = Math.floor(c.time / 86400);
      if (mode === 'session' && day !== currentDay) {
        currentDay = day;
        cumPV = 0;
        cumV = 0;
      }
      if (i < startIdx) continue;
      const tp = (c.high + c.low + c.close) / 3;
      cumPV += tp * c.volume;
      cumV += c.volume;
      values[i] = cumV > 0 ? cumPV / cumV : tp;
    }
    const last = lastNumber(values);
    const price = ctx.candles[lastIdx]?.close ?? null;
    return {
      series: [makeSeries(ctx.candles, values, { id: 'vwap', label: mode === 'session' ? 'VWAP (session)' : `AVWAP (${anchorBars})`, color: PALETTE.violet, lineWidth: 2 })],
      values: { vwap: last, priceVsVwap: last && price ? price - last : null },
    };
  },
};

// ── MFI ──────────────────────────────────────────────────────────────────────
export const mfiIndicator: IndicatorDef = {
  id: 'mfi',
  name: 'Money Flow Index',
  shortName: 'MFI',
  category: 'volume',
  placement: 'pane',
  description: 'Volume-weighted RSI of typical price (MT5 Money Flow Index).',
  mt5Equivalent: 'MFI',
  params: [{ key: 'period', label: 'Length', type: 'number', default: 14, min: 2, max: 200, step: 1 }],
  calculate(ctx, params) {
    const period = Math.round(num(params, 'period', 14));
    const tp = ctx.candles.map((c) => (c.high + c.low + c.close) / 3);
    const posFlow: Nullable = ctx.candles.map((c, i) => (i === 0 ? null : tp[i] > tp[i - 1] ? tp[i] * c.volume : 0));
    const negFlow: Nullable = ctx.candles.map((c, i) => (i === 0 ? null : tp[i] < tp[i - 1] ? tp[i] * c.volume : 0));
    const posSum = sum(posFlow, period);
    const negSum = sum(negFlow, period);
    const mfi: Nullable = tp.map((_, i) => {
      if (posSum[i] === null || negSum[i] === null) return null;
      if (negSum[i] === 0) return 100;
      const ratio = (posSum[i] as number) / (negSum[i] as number);
      return 100 - 100 / (1 + ratio);
    });
    return {
      series: [makeSeries(ctx.candles, mfi, { id: 'mfi', label: `MFI ${period}`, color: PALETTE.teal, pane: 'pane' })],
      levels: [
        { price: 80, label: '80', color: PALETTE.rose, style: 'dashed' },
        { price: 20, label: '20', color: PALETTE.green, style: 'dashed' },
      ],
      values: { mfi: lastNumber(mfi) },
    };
  },
};

// ── Chaikin Money Flow / Oscillator ──────────────────────────────────────────
function moneyFlowVolume(candles: { high: number; low: number; close: number; volume: number }[]): number[] {
  return candles.map((c) => {
    const range = c.high - c.low;
    if (range === 0) return 0;
    return (((c.close - c.low) - (c.high - c.close)) / range) * c.volume;
  });
}

export const cmfIndicator: IndicatorDef = {
  id: 'cmf',
  name: 'Chaikin Money Flow',
  shortName: 'CMF',
  category: 'volume',
  placement: 'pane',
  description: 'Money flow volume normalised by total volume over N bars.',
  params: [{ key: 'period', label: 'Length', type: 'number', default: 20, min: 2, max: 200, step: 1 }],
  calculate(ctx, params) {
    const period = Math.round(num(params, 'period', 20));
    const mfv = moneyFlowVolume(ctx.candles);
    const mfvSum = sum(mfv, period);
    const volSum = sum(ctx.candles.map((c) => c.volume), period);
    const cmf: Nullable = mfvSum.map((v, i) => (v === null || volSum[i] === null || volSum[i] === 0 ? null : v / (volSum[i] as number)));
    return {
      series: [makeSeries(ctx.candles, cmf, { id: 'cmf', label: `CMF ${period}`, color: PALETTE.sky, pane: 'pane', style: 'histogram' })],
      levels: [{ price: 0, label: '0', color: PALETTE.slate, style: 'dotted' }],
      values: { cmf: lastNumber(cmf) },
    };
  },
};

export const chaikinOscillatorIndicator: IndicatorDef = {
  id: 'chaikin-osc',
  name: 'Chaikin Oscillator',
  shortName: 'CHAIKIN',
  category: 'volume',
  placement: 'pane',
  description: 'EMA(3) minus EMA(10) of the accumulation/distribution line.',
  params: [
    { key: 'fast', label: 'Fast', type: 'number', default: 3, min: 1, max: 100, step: 1 },
    { key: 'slow', label: 'Slow', type: 'number', default: 10, min: 2, max: 200, step: 1 },
  ],
  calculate(ctx, params) {
    const mfv = moneyFlowVolume(ctx.candles);
    const adl: number[] = [];
    let acc = 0;
    for (const v of mfv) {
      acc += v;
      adl.push(acc);
    }
    const fast = ema(adl, Math.round(num(params, 'fast', 3)));
    const slow = ema(adl, Math.round(num(params, 'slow', 10)));
    const osc: Nullable = adl.map((_, i) => (fast[i] === null || slow[i] === null ? null : (fast[i] as number) - (slow[i] as number)));
    return {
      series: [makeSeries(ctx.candles, osc, { id: 'chaikin', label: 'Chaikin Osc', color: PALETTE.orange, pane: 'pane', style: 'histogram' })],
      levels: [{ price: 0, label: '0', color: PALETTE.slate, style: 'dotted' }],
      values: { chaikin: lastNumber(osc) },
    };
  },
};

// ── Cumulative volume delta ──────────────────────────────────────────────────
export const cvdIndicator: IndicatorDef = {
  id: 'cvd',
  name: 'Cumulative Volume Delta',
  shortName: 'CVD',
  category: 'volume',
  placement: 'pane',
  description:
    'Approximate delta from bar geometry (buying vs selling pressure). True delta requires tick/level-2 data from the broker feed.',
  params: [{ key: 'resetDaily', label: 'Reset daily', type: 'boolean', default: false }],
  calculate(ctx, params) {
    let cum = 0;
    let day = -1;
    const resetDaily = params.resetDaily === true;
    const cvd = ctx.candles.map((c) => {
      const d = Math.floor(c.time / 86400);
      if (resetDaily && d !== day) {
        day = d;
        cum = 0;
      }
      const range = Math.max(c.high - c.low, Number.EPSILON);
      const delta = (((c.close - c.low) - (c.high - c.close)) / range) * c.volume;
      cum += delta;
      return cum;
    });
    return {
      series: [makeSeries(ctx.candles, cvd, { id: 'cvd', label: 'CVD (approx)', color: PALETTE.lime, pane: 'pane' })],
      values: { cvd: cvd[cvd.length - 1] ?? null },
      notes: ['Delta approximated from OHLC geometry — not exchange-reported aggressive volume.'],
    };
  },
};

// ── Volume profile (visible range) ───────────────────────────────────────────
export interface VolumeProfileBin {
  priceLow: number;
  priceHigh: number;
  volume: number;
  share: number;
}

export function computeVolumeProfile(
  candles: { high: number; low: number; close: number; volume: number; time: number }[],
  bins = 24,
): { bins: VolumeProfileBin[]; poc: number | null; valueAreaHigh: number | null; valueAreaLow: number | null } {
  if (!candles.length) return { bins: [], poc: null, valueAreaHigh: null, valueAreaLow: null };
  const high = Math.max(...candles.map((c) => c.high));
  const low = Math.min(...candles.map((c) => c.low));
  const span = high - low;
  if (span <= 0) return { bins: [], poc: null, valueAreaHigh: null, valueAreaLow: null };
  const step = span / bins;
  const vol = new Array(bins).fill(0);
  for (const c of candles) {
    // Distribute the bar's volume across the bins its range covers.
    const startBin = Math.min(bins - 1, Math.max(0, Math.floor((c.low - low) / step)));
    const endBin = Math.min(bins - 1, Math.max(0, Math.floor((c.high - low) / step)));
    const spread = endBin - startBin + 1;
    for (let b = startBin; b <= endBin; b++) vol[b] += c.volume / spread;
  }
  const total = vol.reduce((a, b) => a + b, 0) || 1;
  const out: VolumeProfileBin[] = vol.map((v, i) => ({
    priceLow: low + i * step,
    priceHigh: low + (i + 1) * step,
    volume: v,
    share: v / total,
  }));
  const pocIdx = vol.indexOf(Math.max(...vol));
  // 70% value area around the POC.
  let area = vol[pocIdx];
  let lo = pocIdx;
  let hi = pocIdx;
  while (area < total * 0.7 && (lo > 0 || hi < bins - 1)) {
    const left = lo > 0 ? vol[lo - 1] : -1;
    const right = hi < bins - 1 ? vol[hi + 1] : -1;
    if (right >= left) {
      hi++;
      area += right;
    } else {
      lo--;
      area += left;
    }
  }
  return { bins: out, poc: low + (pocIdx + 0.5) * step, valueAreaHigh: low + (hi + 1) * step, valueAreaLow: low + lo * step };
}

export const volumeProfileIndicator: IndicatorDef = {
  id: 'volume-profile',
  name: 'Visible Range Volume Profile',
  shortName: 'VRVP',
  category: 'volume',
  placement: 'pane',
  description: 'Volume by price over the visible window with point of control and 70% value area.',
  params: [
    { key: 'bins', label: 'Bins', type: 'number', default: 24, min: 8, max: 80, step: 1 },
    { key: 'lookback', label: 'Lookback bars', type: 'number', default: 300, min: 20, max: 2000, step: 10 },
  ],
  calculate(ctx, params) {
    const lookback = Math.round(num(params, 'lookback', 300));
    const window = ctx.candles.slice(-lookback);
    const profile = computeVolumeProfile(window, Math.round(num(params, 'bins', 24)));
    return {
      // The profile is a horizontal histogram rendered by the chart overlay
      // engine; it is not a time series so no line series are returned.
      series: [],
      levels: [
        ...(profile.poc !== null ? [{ price: profile.poc, label: 'POC', color: PALETTE.amber, style: 'solid' as const }] : []),
        ...(profile.valueAreaHigh !== null ? [{ price: profile.valueAreaHigh, label: 'VAH', color: PALETTE.slate, style: 'dashed' as const }] : []),
        ...(profile.valueAreaLow !== null ? [{ price: profile.valueAreaLow, label: 'VAL', color: PALETTE.slate, style: 'dashed' as const }] : []),
      ],
      values: {
        poc: profile.poc,
        valueAreaHigh: profile.valueAreaHigh,
        valueAreaLow: profile.valueAreaLow,
        maxShare: profile.bins.length ? Math.max(...profile.bins.map((b) => b.share)) : null,
      },
      notes: profile.bins.slice(-3).map((b) => `${b.priceLow.toFixed(2)}–${b.priceHigh.toFixed(2)}: ${(b.share * 100).toFixed(1)}%`),
    } satisfies IndicatorOutput;
  },
};

export const VOLUME_INDICATORS: IndicatorDef[] = [
  volumeIndicator, obvIndicator, vwapIndicator, mfiIndicator, cmfIndicator,
  chaikinOscillatorIndicator, cvdIndicator, volumeProfileIndicator,
];
