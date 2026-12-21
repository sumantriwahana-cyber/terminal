import type { Candle } from '@/types/market';
import type { IndicatorDef, IndicatorMarker } from './types';
import type { Nullable } from './math';
import { atr, ema, highest, lastNumber, lowest, rma, sma, trueRange } from './math';
import { makeSeries, PALETTE, num, sourceSeries, str, SOURCE_OPTIONS } from './helpers';

// ── Parabolic SAR ────────────────────────────────────────────────────────────
export function parabolicSar(candles: Candle[], step = 0.02, max = 0.2): { sar: Nullable; trend: Array<1 | -1 | null> } {
  const n = candles.length;
  const sar: Nullable = new Array(n).fill(null);
  const trend: Array<1 | -1 | null> = new Array(n).fill(null);
  if (n < 2) return { sar, trend };
  let isUp = candles[1].close >= candles[0].close;
  let af = step;
  let extreme = isUp ? Math.max(candles[0].high, candles[1].high) : Math.min(candles[0].low, candles[1].low);
  let current = isUp ? Math.min(candles[0].low, candles[1].low) : Math.max(candles[0].high, candles[1].high);
  sar[1] = current;
  trend[1] = isUp ? 1 : -1;
  for (let i = 2; i < n; i++) {
    const c = candles[i];
    let next = current + af * (extreme - current);
    if (isUp) {
      next = Math.min(next, candles[i - 1].low, candles[i - 2].low);
      if (c.low < next) {
        isUp = false;
        next = extreme;
        extreme = c.low;
        af = step;
      } else if (c.high > extreme) {
        extreme = c.high;
        af = Math.min(max, af + step);
      }
    } else {
      next = Math.max(next, candles[i - 1].high, candles[i - 2].high);
      if (c.high > next) {
        isUp = true;
        next = extreme;
        extreme = c.high;
        af = step;
      } else if (c.low < extreme) {
        extreme = c.low;
        af = Math.min(max, af + step);
      }
    }
    current = next;
    sar[i] = current;
    trend[i] = isUp ? 1 : -1;
  }
  return { sar, trend };
}

export const psarIndicator: IndicatorDef = {
  id: 'psar',
  name: 'Parabolic SAR',
  shortName: 'PSAR',
  category: 'trend',
  placement: 'overlay',
  description: 'Stop-and-reverse trail that accelerates with the trend (MT5 Parabolic SAR).',
  mt5Equivalent: 'Parabolic SAR',
  params: [
    { key: 'step', label: 'Step', type: 'number', default: 0.02, min: 0.001, max: 1, step: 0.001 },
    { key: 'max', label: 'Maximum', type: 'number', default: 0.2, min: 0.01, max: 2, step: 0.01 },
  ],
  calculate(ctx, params) {
    const { sar, trend } = parabolicSar(ctx.candles, num(params, 'step', 0.02), num(params, 'max', 0.2));
    const dots: Nullable = sar.map((v) => v);
    return {
      series: [makeSeries(ctx.candles, dots, { id: 'psar', label: 'PSAR', color: PALETTE.amber, lineWidth: 1 })],
      values: { sar: lastNumber(sar), direction: lastNumber(trend) },
      notes: lastNumber(trend) === 1 ? ['PSAR below price — uptrend'] : ['PSAR above price — downtrend'],
    };
  },
};

// ── Supertrend ───────────────────────────────────────────────────────────────
export function supertrend(candles: Candle[], period = 10, multiplier = 3): { line: Nullable; direction: Array<1 | -1 | null> } {
  const n = candles.length;
  const a = atr(candles, period);
  const line: Nullable = new Array(n).fill(null);
  const direction: Array<1 | -1 | null> = new Array(n).fill(null);
  let upperBand: number | null = null;
  let lowerBand: number | null = null;
  let dir: 1 | -1 = 1;
  for (let i = 0; i < n; i++) {
    const av = a[i];
    if (av === null) continue;
    const c = candles[i];
    const hl2 = (c.high + c.low) / 2;
    const basicUpper = hl2 + multiplier * av;
    const basicLower = hl2 - multiplier * av;
    const prevClose = candles[i - 1]?.close ?? c.close;
    upperBand = upperBand === null ? basicUpper : basicUpper < upperBand || prevClose > upperBand ? basicUpper : upperBand;
    lowerBand = lowerBand === null ? basicLower : basicLower > lowerBand || prevClose < lowerBand ? basicLower : lowerBand;
    if (dir === 1 && c.close < lowerBand) dir = -1;
    else if (dir === -1 && c.close > upperBand) dir = 1;
    direction[i] = dir;
    line[i] = dir === 1 ? lowerBand : upperBand;
  }
  return { line, direction };
}

export const supertrendIndicator: IndicatorDef = {
  id: 'supertrend',
  name: 'Supertrend',
  shortName: 'ST',
  category: 'trend',
  placement: 'overlay',
  description: 'ATR band that flips with trend; widely used for trailing stops and regime filters.',
  params: [
    { key: 'period', label: 'ATR Length', type: 'number', default: 10, min: 1, max: 200, step: 1 },
    { key: 'multiplier', label: 'Multiplier', type: 'number', default: 3, min: 0.1, max: 20, step: 0.1 },
  ],
  calculate(ctx, params) {
    const { line, direction } = supertrend(ctx.candles, Math.round(num(params, 'period', 10)), num(params, 'multiplier', 3));
    const up: Nullable = line.map((v, i) => (direction[i] === 1 ? v : null));
    const down: Nullable = line.map((v, i) => (direction[i] === -1 ? v : null));
    return {
      series: [
        makeSeries(ctx.candles, up, { id: 'st-up', label: 'Supertrend up', color: PALETTE.green, lineWidth: 2 }),
        makeSeries(ctx.candles, down, { id: 'st-down', label: 'Supertrend down', color: PALETTE.rose, lineWidth: 2 }),
      ],
      values: { supertrend: lastNumber(line), direction: lastNumber(direction) },
    };
  },
};

// ── ADX / DMI ────────────────────────────────────────────────────────────────
export function dmi(candles: Candle[], period = 14) {
  const plusDM: Nullable = candles.map((c, i) => {
    if (i === 0) return null;
    const up = c.high - candles[i - 1].high;
    const down = candles[i - 1].low - c.low;
    return up > down && up > 0 ? up : 0;
  });
  const minusDM: Nullable = candles.map((c, i) => {
    if (i === 0) return null;
    const up = c.high - candles[i - 1].high;
    const down = candles[i - 1].low - c.low;
    return down > up && down > 0 ? down : 0;
  });
  const tr = rma(trueRange(candles), period);
  const plusDI: Nullable = candles.map((_, i) => {
    const dm = rma(plusDM, period)[i];
    const t = tr[i];
    return dm === null || t === null || t === 0 ? null : (dm / t) * 100;
  });
  const minusDI: Nullable = candles.map((_, i) => {
    const dm = rma(minusDM, period)[i];
    const t = tr[i];
    return dm === null || t === null || t === 0 ? null : (dm / t) * 100;
  });
  const dx: Nullable = plusDI.map((p, i) => {
    const m = minusDI[i];
    if (p === null || m === null || p + m === 0) return null;
    return (Math.abs(p - m) / (p + m)) * 100;
  });
  const adx = rma(dx, period);
  return { plusDI, minusDI, adx };
}

export const adxIndicator: IndicatorDef = {
  id: 'adx',
  name: 'ADX / DMI',
  shortName: 'ADX',
  category: 'trend',
  placement: 'pane',
  description: 'Trend strength (ADX) plus directional movement (+DI / −DI).',
  mt5Equivalent: 'ADX',
  params: [{ key: 'period', label: 'Length', type: 'number', default: 14, min: 2, max: 200, step: 1 }],
  calculate(ctx, params) {
    const period = Math.round(num(params, 'period', 14));
    const { plusDI, minusDI, adx } = dmi(ctx.candles, period);
    return {
      series: [
        makeSeries(ctx.candles, adx, { id: 'adx', label: 'ADX', color: PALETTE.amber, pane: 'pane', lineWidth: 2 }),
        makeSeries(ctx.candles, plusDI, { id: 'di+', label: '+DI', color: PALETTE.green, pane: 'pane' }),
        makeSeries(ctx.candles, minusDI, { id: 'di-', label: '−DI', color: PALETTE.rose, pane: 'pane' }),
      ],
      levels: [{ price: 20, label: '20', color: PALETTE.slate, style: 'dashed' }, { price: 40, label: '40', color: PALETTE.slate, style: 'dotted' }],
      values: { adx: lastNumber(adx), plusDI: lastNumber(plusDI), minusDI: lastNumber(minusDI) },
    };
  },
};

// ── Aroon ────────────────────────────────────────────────────────────────────
export const aroonIndicator: IndicatorDef = {
  id: 'aroon',
  name: 'Aroon',
  shortName: 'AROON',
  category: 'trend',
  placement: 'pane',
  description: 'Bars since the period high/low — early trend-change detector.',
  params: [{ key: 'period', label: 'Length', type: 'number', default: 14, min: 2, max: 200, step: 1 }],
  calculate(ctx, params) {
    const period = Math.round(num(params, 'period', 14));
    const up: Nullable = new Array(ctx.candles.length).fill(null);
    const down: Nullable = new Array(ctx.candles.length).fill(null);
    for (let i = period; i < ctx.candles.length; i++) {
      let hiIdx = i, loIdx = i;
      for (let j = i - period; j <= i; j++) {
        if (ctx.candles[j].high >= ctx.candles[hiIdx].high) hiIdx = j;
        if (ctx.candles[j].low <= ctx.candles[loIdx].low) loIdx = j;
      }
      up[i] = ((period - (i - hiIdx)) / period) * 100;
      down[i] = ((period - (i - loIdx)) / period) * 100;
    }
    const osc: Nullable = up.map((v, i) => (v === null || down[i] === null ? null : v - (down[i] as number)));
    return {
      series: [
        makeSeries(ctx.candles, up, { id: 'aroon-up', label: 'Aroon Up', color: PALETTE.green, pane: 'pane' }),
        makeSeries(ctx.candles, down, { id: 'aroon-down', label: 'Aroon Down', color: PALETTE.rose, pane: 'pane' }),
        makeSeries(ctx.candles, osc, { id: 'aroon-osc', label: 'Aroon Osc', color: PALETTE.cyan, pane: 'pane', lineStyle: 'dashed' }),
      ],
      values: { up: lastNumber(up), down: lastNumber(down), oscillator: lastNumber(osc) },
    };
  },
};

// ── Vortex ───────────────────────────────────────────────────────────────────
export const vortexIndicator: IndicatorDef = {
  id: 'vortex',
  name: 'Vortex Indicator',
  shortName: 'VI',
  category: 'trend',
  placement: 'pane',
  description: 'Directional movement based on high/low displacement versus true range.',
  params: [{ key: 'period', label: 'Length', type: 'number', default: 14, min: 2, max: 200, step: 1 }],
  calculate(ctx, params) {
    const period = Math.round(num(params, 'period', 14));
    const tr = trueRange(ctx.candles);
    const vPlusRaw = ctx.candles.map((c, i) => (i === 0 ? 0 : Math.abs(c.high - ctx.candles[i - 1].low)));
    const vMinusRaw = ctx.candles.map((c, i) => (i === 0 ? 0 : Math.abs(c.low - ctx.candles[i - 1].high)));
    const sum = (arr: number[]) =>
      arr.map((_, i) => {
        if (i < period - 1) return null;
        let s = 0;
        for (let j = 0; j < period; j++) s += arr[i - j];
        return s;
      });
    const trSum = sum(tr);
    const plusSum = sum(vPlusRaw);
    const minusSum = sum(vMinusRaw);
    const viPlus: Nullable = trSum.map((t, i) => (t === null || t === 0 || plusSum[i] === null ? null : (plusSum[i] as number) / t));
    const viMinus: Nullable = trSum.map((t, i) => (t === null || t === 0 || minusSum[i] === null ? null : (minusSum[i] as number) / t));
    return {
      series: [
        makeSeries(ctx.candles, viPlus, { id: 'vi+', label: 'VI+', color: PALETTE.green, pane: 'pane' }),
        makeSeries(ctx.candles, viMinus, { id: 'vi-', label: 'VI−', color: PALETTE.rose, pane: 'pane' }),
      ],
      levels: [{ price: 1, label: '1.0', color: PALETTE.slate, style: 'dashed' }],
      values: { viPlus: lastNumber(viPlus), viMinus: lastNumber(viMinus) },
    };
  },
};

// ── Ichimoku ─────────────────────────────────────────────────────────────────
export const ichimokuIndicator: IndicatorDef = {
  id: 'ichimoku',
  name: 'Ichimoku Kinko Hyo',
  shortName: 'ICHIMOKU',
  category: 'trend',
  placement: 'overlay',
  description: 'Tenkan, Kijun, Senkou A/B cloud and Chikou span with proper displacement.',
  mt5Equivalent: 'Ichimoku Kinko Hyo',
  params: [
    { key: 'tenkan', label: 'Tenkan', type: 'number', default: 9, min: 1, max: 200, step: 1 },
    { key: 'kijun', label: 'Kijun', type: 'number', default: 26, min: 1, max: 400, step: 1 },
    { key: 'senkou', label: 'Senkou B', type: 'number', default: 52, min: 2, max: 800, step: 1 },
  ],
  calculate(ctx, params) {
    const tenkanP = Math.round(num(params, 'tenkan', 9));
    const kijunP = Math.round(num(params, 'kijun', 26));
    const senkouP = Math.round(num(params, 'senkou', 52));
    const highs = ctx.candles.map((c) => c.high);
    const lows = ctx.candles.map((c) => c.low);
    const mid = (period: number): Nullable => {
      const hh = highest(highs, period);
      const ll = lowest(lows, period);
      return hh.map((h, i) => (h === null || ll[i] === null ? null : (h + (ll[i] as number)) / 2));
    };
    const tenkan = mid(tenkanP);
    const kijun = mid(kijunP);
    const senkouA = tenkan.map((t, i) => (t === null || kijun[i] === null ? null : (t + (kijun[i] as number)) / 2));
    const senkouB = mid(senkouP);
    // Displace Senkou spans forward by `kijunP` bars.
    const shiftForward = (arr: Nullable, by: number): Nullable => {
      const out: Nullable = new Array(arr.length).fill(null);
      for (let i = 0; i < arr.length; i++) {
        const target = i + by;
        if (target < arr.length) out[target] = arr[i];
      }
      return out;
    };
    const spanA = shiftForward(senkouA, kijunP);
    const spanB = shiftForward(senkouB, kijunP);
    const chikou: Nullable = ctx.candles.map((_, i) => (i + kijunP < ctx.candles.length ? ctx.candles[i + kijunP].close : null));
    const cloudBull = (() => {
      const lastA = lastNumber(spanA);
      const lastB = lastNumber(spanB);
      if (lastA === null || lastB === null) return null;
      return lastA > lastB ? 1 : -1;
    })();
    return {
      series: [
        makeSeries(ctx.candles, tenkan, { id: 'tenkan', label: 'Tenkan', color: PALETTE.cyan }),
        makeSeries(ctx.candles, kijun, { id: 'kijun', label: 'Kijun', color: PALETTE.rose }),
        makeSeries(ctx.candles, spanA, { id: 'senkou-a', label: 'Senkou A', color: PALETTE.green, lineStyle: 'dashed' }),
        makeSeries(ctx.candles, spanB, { id: 'senkou-b', label: 'Senkou B', color: PALETTE.orange, lineStyle: 'dashed' }),
        makeSeries(ctx.candles, chikou, { id: 'chikou', label: 'Chikou', color: PALETTE.violet, lineWidth: 1 }),
      ],
      values: {
        tenkan: lastNumber(tenkan),
        kijun: lastNumber(kijun),
        senkouA: lastNumber(spanA),
        senkouB: lastNumber(spanB),
        cloudDirection: cloudBull,
      },
    };
  },
};

// ── Alligator ────────────────────────────────────────────────────────────────
export const alligatorIndicator: IndicatorDef = {
  id: 'alligator',
  name: 'Alligator',
  shortName: 'GATOR',
  category: 'trend',
  placement: 'overlay',
  description: 'Three smoothed median averages displaced forward (jaw/teeth/lips).',
  mt5Equivalent: 'Alligator',
  params: [],
  calculate(ctx) {
    const median = ctx.candles.map((c) => (c.high + c.low) / 2);
    const shift = (arr: Nullable, by: number): Nullable => {
      const out: Nullable = new Array(arr.length).fill(null);
      for (let i = 0; i + by < arr.length; i++) out[i + by] = arr[i];
      return out;
    };
    const jaw = shift(rma(median, 13), 8);
    const teeth = shift(rma(median, 8), 5);
    const lips = shift(rma(median, 5), 3);
    const jLast = lastNumber(jaw);
    const tLast = lastNumber(teeth);
    const lLast = lastNumber(lips);
    const sleeping = [jLast, tLast, lLast].every((v) => v !== null) && Math.max(jLast!, tLast!, lLast!) - Math.min(jLast!, tLast!, lLast!) < (jLast! * 0.0005);
    return {
      series: [
        makeSeries(ctx.candles, jaw, { id: 'gator-jaw', label: 'Jaw (13,8)', color: PALETTE.blue }),
        makeSeries(ctx.candles, teeth, { id: 'gator-teeth', label: 'Teeth (8,5)', color: PALETTE.rose }),
        makeSeries(ctx.candles, lips, { id: 'gator-lips', label: 'Lips (5,3)', color: PALETTE.green }),
      ],
      values: { jaw: jLast, teeth: tLast, lips: lLast, sleeping: sleeping ? 1 : 0 },
      notes: [sleeping ? 'Alligator sleeping — range conditions' : 'Alligator open — directional move'],
    };
  },
};

// ── Fractals (MT5 parity) ────────────────────────────────────────────────────
export function fractals(candles: Candle[], window = 2): { up: Array<number | null>; down: Array<number | null> } {
  const up: Array<number | null> = new Array(candles.length).fill(null);
  const down: Array<number | null> = new Array(candles.length).fill(null);
  for (let i = window; i < candles.length - window; i++) {
    const c = candles[i];
    let isUp = true;
    let isDown = true;
    for (let j = 1; j <= window; j++) {
      if (candles[i - j].high >= c.high || candles[i + j].high >= c.high) isUp = false;
      if (candles[i - j].low <= c.low || candles[i + j].low <= c.low) isDown = false;
    }
    if (isUp) up[i] = c.high;
    if (isDown) down[i] = c.low;
  }
  return { up, down };
}

export const fractalsIndicator: IndicatorDef = {
  id: 'fractals',
  name: 'Fractals',
  shortName: 'FRACTALS',
  category: 'mt5',
  placement: 'overlay',
  description: 'Five-bar Bill Williams fractals (MT5 Fractals). Uses confirmed bars only.',
  mt5Equivalent: 'Fractals',
  params: [{ key: 'window', label: 'Bars each side', type: 'number', default: 2, min: 1, max: 10, step: 1 }],
  calculate(ctx, params) {
    const { up, down } = fractals(ctx.candles, Math.round(num(params, 'window', 2)));
    const markers: IndicatorMarker[] = [];
    up.forEach((v, i) => {
      if (v !== null) markers.push({ time: ctx.candles[i].time, position: 'aboveBar', shape: 'arrowDown', color: PALETTE.rose, text: 'F' });
    });
    down.forEach((v, i) => {
      if (v !== null) markers.push({ time: ctx.candles[i].time, position: 'belowBar', shape: 'arrowUp', color: PALETTE.green, text: 'F' });
    });
    return {
      series: [
        makeSeries(ctx.candles, up, { id: 'fractal-up', label: 'Up fractal', color: PALETTE.rose, lineWidth: 1 }),
        makeSeries(ctx.candles, down, { id: 'fractal-down', label: 'Down fractal', color: PALETTE.green, lineWidth: 1 }),
      ],
      markers,
      values: { lastUp: lastNumber(up), lastDown: lastNumber(down) },
    };
  },
};

// ── ZigZag ───────────────────────────────────────────────────────────────────
export interface Pivot {
  index: number;
  time: number;
  price: number;
  kind: 'high' | 'low';
}

/** Percentage-deviation ZigZag pivots — used by market structure and S/R tools. */
export function zigzag(candles: Candle[], deviationPercent = 2): Pivot[] {
  const pivots: Pivot[] = [];
  if (candles.length < 3) return pivots;
  let lastKind: 'high' | 'low' = candles[0].close < candles[candles.length - 1].close ? 'low' : 'high';
  let extremeIdx = 0;
  let extremePrice = candles[0][lastKind === 'high' ? 'high' : 'low'];
  const threshold = Math.abs(deviationPercent) / 100;
  for (let i = 1; i < candles.length; i++) {
    const c = candles[i];
    if (lastKind === 'high') {
      if (c.high > extremePrice) {
        extremePrice = c.high;
        extremeIdx = i;
      } else if (c.low < extremePrice * (1 - threshold)) {
        pivots.push({ index: extremeIdx, time: candles[extremeIdx].time, price: extremePrice, kind: 'high' });
        lastKind = 'low';
        extremePrice = c.low;
        extremeIdx = i;
      }
    } else if (c.low < extremePrice) {
      extremePrice = c.low;
      extremeIdx = i;
    } else if (c.high > extremePrice * (1 + threshold)) {
      pivots.push({ index: extremeIdx, time: candles[extremeIdx].time, price: extremePrice, kind: 'low' });
      lastKind = 'high';
      extremePrice = c.high;
      extremeIdx = i;
    }
  }
  pivots.push({ index: extremeIdx, time: candles[extremeIdx].time, price: extremePrice, kind: lastKind });
  return pivots;
}

export const zigzagIndicator: IndicatorDef = {
  id: 'zigzag',
  name: 'ZigZag',
  shortName: 'ZIGZAG',
  category: 'structure',
  placement: 'overlay',
  description: 'Percentage-deviation swing filter. Pivots feed the market-structure engine.',
  params: [{ key: 'deviation', label: 'Deviation %', type: 'number', default: 2, min: 0.05, max: 50, step: 0.05 }],
  calculate(ctx, params) {
    const pivots = zigzag(ctx.candles, num(params, 'deviation', 2));
    const up: Nullable = new Array(ctx.candles.length).fill(null);
    const down: Nullable = new Array(ctx.candles.length).fill(null);
    for (let i = 0; i < pivots.length; i++) {
      const p = pivots[i];
      const next = pivots[i + 1];
      if (!next) break;
      for (let j = p.index; j <= next.index; j++) {
        const t = (j - p.index) / Math.max(1, next.index - p.index);
        const val = p.price + (next.price - p.price) * t;
        if (p.kind === 'low') down[j] = val;
        else up[j] = val;
      }
    }
    return {
      series: [makeSeries(ctx.candles, up, { id: 'zigzag-high', label: 'ZigZag high', color: PALETTE.rose }), makeSeries(ctx.candles, down, { id: 'zigzag-low', label: 'ZigZag low', color: PALETTE.green })],
      values: { pivots: pivots.length, lastPivot: pivots[pivots.length - 1]?.price ?? null },
      notes: pivots.slice(-3).map((p) => `${p.kind.toUpperCase()} @ ${p.price}`),
    };
  },
};

// ── Ehlers-style trend filter (EMA slope) ────────────────────────────────────
export const emaSlopeIndicator: IndicatorDef = {
  id: 'ema-slope',
  name: 'EMA Slope Trend',
  shortName: 'SLOPE',
  category: 'trend',
  placement: 'pane',
  description: 'ATR-normalised EMA slope — the trend classifier also used by the signal engine.',
  params: [
    { key: 'fast', label: 'Fast EMA', type: 'number', default: 21, min: 2, max: 200, step: 1 },
    { key: 'slow', label: 'Slow EMA', type: 'number', default: 55, min: 3, max: 400, step: 1 },
    { key: 'atrPeriod', label: 'ATR Length', type: 'number', default: 14, min: 1, max: 200, step: 1 },
    { key: 'source', label: 'Source', type: 'source', default: 'close', options: SOURCE_OPTIONS },
  ],
  calculate(ctx, params) {
    const src = sourceSeries(ctx.candles, str(params, 'source', 'close') as never);
    const fast = ema(src, Math.round(num(params, 'fast', 21)));
    const slow = ema(src, Math.round(num(params, 'slow', 55)));
    const a = atr(ctx.candles, Math.round(num(params, 'atrPeriod', 14)));
    const slope: Nullable = fast.map((v, i) => {
      const prev = fast[i - 1];
      if (v === null || prev === null || prev === undefined || a[i] === null || a[i] === 0) return null;
      return (v - prev) / (a[i] as number);
    });
    const rel: Nullable = fast.map((v, i) => (v === null || slow[i] === null ? null : v - (slow[i] as number)));
    const last = lastNumber(slope);
    const classification = last === null ? null : last > 0.25 ? 2 : last > 0.05 ? 1 : last < -0.25 ? -2 : last < -0.05 ? -1 : 0;
    return {
      series: [
        makeSeries(ctx.candles, slope, { id: 'ema-slope', label: 'EMA slope (ATR)', color: PALETTE.cyan, pane: 'pane', lineWidth: 2 }),
        makeSeries(ctx.candles, rel, { id: 'ema-relative', label: 'Fast − Slow', color: PALETTE.slate, pane: 'pane', lineStyle: 'dashed' }),
      ],
      levels: [{ price: 0, label: '0', color: PALETTE.slate, style: 'dotted' }],
      values: { slope: last, classification },
    };
  },
};

// ── Market structure ─────────────────────────────────────────────────────────
export const marketStructureIndicator: IndicatorDef = {
  id: 'market-structure',
  name: 'Market Structure (BOS / CHoCH)',
  shortName: 'MS',
  category: 'structure',
  placement: 'overlay',
  description: 'Swing labelling (HH/HL/LH/LL) with break-of-structure and change-of-character detection.',
  params: [
    { key: 'deviation', label: 'Swing deviation %', type: 'number', default: 1.2, min: 0.05, max: 20, step: 0.05 },
  ],
  calculate(ctx, params) {
    const candles = ctx.candles;
    const pivots = zigzag(candles, num(params, 'deviation', 1.2));
    const markers: IndicatorMarker[] = [];
    const swingHigh: Nullable = new Array(candles.length).fill(null);
    const swingLow: Nullable = new Array(candles.length).fill(null);
    const labels: string[] = [];
    let lastHigh: number | null = null;
    let lastLow: number | null = null;
    let bias: 'bull' | 'bear' | null = null;

    for (const p of pivots) {
      if (p.kind === 'high') {
        swingHigh[p.index] = p.price;
        if (lastHigh !== null) {
          const hh = p.price > lastHigh;
          labels.push(hh ? 'HH' : 'LH');
          markers.push({
            time: p.time, position: 'aboveBar', shape: 'circle',
            color: hh ? PALETTE.green : PALETTE.rose, text: hh ? 'HH' : 'LH',
          });
        }
        lastHigh = p.price;
        if (bias === 'bull' && p.price > (lastLow ?? -Infinity)) bias = 'bull';
      } else {
        swingLow[p.index] = p.price;
        if (lastLow !== null) {
          const hl = p.price > lastLow;
          labels.push(hl ? 'HL' : 'LL');
          markers.push({
            time: p.time, position: 'belowBar', shape: 'circle',
            color: hl ? PALETTE.green : PALETTE.rose, text: hl ? 'HL' : 'LL',
          });
        }
        lastLow = p.price;
      }
    }

    // Break of structure: close beyond the most recent confirmed swing.
    let lastConfirmedHigh: { price: number; index: number } | null = null;
    let lastConfirmedLow: { price: number; index: number } | null = null;
    let structureBias: 'bull' | 'bear' | null = null;
    const notes: string[] = [];
    for (let i = 0; i < candles.length; i++) {
      if (pivots.some((p) => p.index === i && p.kind === 'high')) {
        lastConfirmedHigh = { price: candles[i].high, index: i };
      }
      if (pivots.some((p) => p.index === i && p.kind === 'low')) {
        lastConfirmedLow = { price: candles[i].low, index: i };
      }
      const c = candles[i];
      if (lastConfirmedHigh && i > lastConfirmedHigh.index && c.close > lastConfirmedHigh.price) {
        const isChoch = structureBias === 'bear';
        structureBias = 'bull';
        markers.push({
          time: c.time, position: 'belowBar', shape: 'arrowUp',
          color: isChoch ? PALETTE.amber : PALETTE.green, text: isChoch ? 'CHoCH' : 'BOS',
        });
        notes.push(`${isChoch ? 'CHoCH' : 'BOS'} bullish @ ${c.time}`);
        lastConfirmedHigh = null;
      } else if (lastConfirmedLow && i > lastConfirmedLow.index && c.close < lastConfirmedLow.price) {
        const isChoch = structureBias === 'bull';
        structureBias = 'bear';
        markers.push({
          time: c.time, position: 'aboveBar', shape: 'arrowDown',
          color: isChoch ? PALETTE.amber : PALETTE.rose, text: isChoch ? 'CHoCH' : 'BOS',
        });
        notes.push(`${isChoch ? 'CHoCH' : 'BOS'} bearish @ ${c.time}`);
        lastConfirmedLow = null;
      }
    }

    return {
      series: [
        makeSeries(ctx.candles, swingHigh, { id: 'ms-high', label: 'Swing high', color: PALETTE.rose, lineStyle: 'dotted' }),
        makeSeries(ctx.candles, swingLow, { id: 'ms-low', label: 'Swing low', color: PALETTE.green, lineStyle: 'dotted' }),
      ],
      markers: markers.slice(-80),
      values: {
        bias: structureBias === 'bull' ? 1 : structureBias === 'bear' ? -1 : 0,
        swings: labels.length,
        lastSwingHigh: lastConfirmedHigh?.price ?? null,
        lastSwingLow: lastConfirmedLow?.price ?? null,
      },
      notes: notes.slice(-4),
    };
  },
};

export const TREND_INDICATORS: IndicatorDef[] = [
  psarIndicator, supertrendIndicator, adxIndicator, aroonIndicator, vortexIndicator,
  ichimokuIndicator, alligatorIndicator, fractalsIndicator, zigzagIndicator,
  emaSlopeIndicator, marketStructureIndicator,
];
