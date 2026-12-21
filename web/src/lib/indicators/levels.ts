import type { Candle } from '@/types/market';
import type { IndicatorDef, IndicatorLevel, IndicatorZone } from './types';
import { aggregateCandles } from '../market/timeframes';
import { ema, lastNumber, median } from './math';
import { zigzag, type Pivot } from './trend';
import { makeSeries, PALETTE, num } from './helpers';

// ── Classic pivot points (previous period) ───────────────────────────────────
export interface PivotLevels {
  pivot: number;
  r1: number; r2: number; r3: number;
  s1: number; s2: number; s3: number;
}

export function classicPivots(c: { high: number; low: number; close: number }): PivotLevels {
  const pivot = (c.high + c.low + c.close) / 3;
  const range = c.high - c.low;
  return {
    pivot,
    r1: 2 * pivot - c.low,
    s1: 2 * pivot - c.high,
    r2: pivot + range,
    s2: pivot - range,
    r3: c.high + 2 * (pivot - c.low),
    s3: c.low - 2 * (c.high - pivot),
  };
}

export const pivotPointsIndicator: IndicatorDef = {
  id: 'pivot-points',
  name: 'Pivot Points (Classic)',
  shortName: 'PIVOTS',
  category: 'levels',
  placement: 'overlay',
  description: 'Floor-trader pivots computed from the previous daily / weekly / monthly candle.',
  params: [
    {
      key: 'period', label: 'Period', type: 'select', default: 'D1',
      options: [{ value: 'D1', label: 'Daily' }, { value: 'W1', label: 'Weekly' }, { value: 'MN1', label: 'Monthly' }],
    },
  ],
  calculate(ctx, params) {
    const period = (String(params.period ?? 'D1') as 'D1' | 'W1' | 'MN1');
    const aggregated = aggregateCandles(ctx.candles, period);
    const prev = aggregated[aggregated.length - 2];
    if (!prev) return { series: [], values: {} as Record<string, number | null>, notes: [`Not enough history for ${period} pivots`] };
    const p = classicPivots(prev);
    const levels: IndicatorLevel[] = [
      { price: p.r3, label: 'R3', color: PALETTE.rose },
      { price: p.r2, label: 'R2', color: PALETTE.rose },
      { price: p.r1, label: 'R1', color: PALETTE.orange },
      { price: p.pivot, label: 'P', color: PALETTE.amber, style: 'solid' },
      { price: p.s1, label: 'S1', color: PALETTE.green },
      { price: p.s2, label: 'S2', color: PALETTE.teal },
      { price: p.s3, label: 'S3', color: PALETTE.teal },
    ];
    return {
      series: [],
      levels,
      values: { pivot: p.pivot, r1: p.r1, r2: p.r2, r3: p.r3, s1: p.s1, s2: p.s2, s3: p.s3 },
    };
  },
};

// ── Fibonacci retracement of the last impulse ────────────────────────────────
export const FIB_RATIOS = [0, 0.236, 0.382, 0.5, 0.618, 0.705, 0.786, 1];

export const fibonacciLevelsIndicator: IndicatorDef = {
  id: 'fib-levels',
  name: 'Fibonacci Levels (auto)',
  shortName: 'FIB',
  category: 'levels',
  placement: 'overlay',
  description: 'Auto Fibonacci retracement between the last confirmed swing high and low.',
  params: [
    { key: 'deviation', label: 'Swing deviation %', type: 'number', default: 1.5, min: 0.05, max: 20, step: 0.05 },
    { key: 'extension', label: 'Show extensions', type: 'boolean', default: true },
  ],
  calculate(ctx, params) {
    const pivots = zigzag(ctx.candles, num(params, 'deviation', 1.5));
    if (pivots.length < 2) return { series: [], values: {} as Record<string, number | null>, notes: ['Not enough swings for Fibonacci levels'] };
    const last = pivots[pivots.length - 1];
    const prev = pivots[pivots.length - 2];
    const high = last.kind === 'high' ? last.price : prev.price;
    const low = last.kind === 'low' ? last.price : prev.price;
    const diff = high - low;
    const levels: IndicatorLevel[] = FIB_RATIOS.map((r) => ({
      price: high - diff * r,
      label: `${(r * 100).toFixed(1)}%`,
      color: r === 0.618 || r === 0.5 ? PALETTE.amber : PALETTE.blue,
      style: 'dashed',
    }));
    if (params.extension === true) {
      for (const ext of [1.272, 1.618, 2]) {
        levels.push({ price: high + diff * (ext - 1), label: `${(ext * 100).toFixed(1)}%`, color: PALETTE.violet, style: 'dotted' });
      }
    }
    return {
      series: [],
      levels,
      values: { swingHigh: high, swingLow: low, retracement: lastNumber([high - diff * 0.618]) },
      notes: [`Impulse ${low.toFixed(4)} → ${high.toFixed(4)}`],
    };
  },
};

// ── Auto support & resistance from swing clustering ──────────────────────────
export interface SRZone {
  price: number;
  strength: number;
  kind: 'support' | 'resistance';
}

export function autoSupportResistance(
  candles: Candle[],
  opts: { deviationPercent?: number; tolerancePercent?: number; maxLevels?: number } = {},
): SRZone[] {
  const deviation = opts.deviationPercent ?? 1.2;
  const tolerance = (opts.tolerancePercent ?? 0.35) / 100;
  const maxLevels = opts.maxLevels ?? 8;
  const pivots = zigzag(candles, deviation);
  if (!pivots.length) return [];
  const lastClose = candles[candles.length - 1].close;
  const clusters: Array<{ prices: number[]; kinds: Array<'high' | 'low'> }> = [];
  for (const p of pivots) {
    const toleranceAbs = Math.max(p.price * tolerance, 1e-9);
    const existing = clusters.find((c) => Math.abs(median(c.prices) - p.price) <= toleranceAbs);
    if (existing) {
      existing.prices.push(p.price);
      existing.kinds.push(p.kind);
    } else {
      clusters.push({ prices: [p.price], kinds: [p.kind] });
    }
  }
  return clusters
    .map((c) => {
      const price = median(c.prices);
      return {
        price,
        strength: c.prices.length,
        kind: (price < lastClose ? 'support' : 'resistance') as 'support' | 'resistance',
      };
    })
    .sort((a, b) => b.strength - a.strength)
    .slice(0, maxLevels)
    .sort((a, b) => b.price - a.price);
}

export const autoSRIndicator: IndicatorDef = {
  id: 'auto-sr',
  name: 'Auto Support & Resistance',
  shortName: 'S/R',
  category: 'levels',
  placement: 'overlay',
  description: 'Clusters swing pivots into ranked support and resistance levels.',
  params: [
    { key: 'deviation', label: 'Swing deviation %', type: 'number', default: 1.2, min: 0.05, max: 20, step: 0.05 },
    { key: 'tolerance', label: 'Cluster tolerance %', type: 'number', default: 0.35, min: 0.02, max: 5, step: 0.01 },
    { key: 'maxLevels', label: 'Max levels', type: 'number', default: 8, min: 2, max: 20, step: 1 },
  ],
  calculate(ctx, params) {
    const zones = autoSupportResistance(ctx.candles, {
      deviationPercent: num(params, 'deviation', 1.2),
      tolerancePercent: num(params, 'tolerance', 0.35),
      maxLevels: Math.round(num(params, 'maxLevels', 8)),
    });
    return {
      series: [],
      levels: zones.map((z) => ({
        price: z.price,
        label: `${z.kind === 'support' ? 'S' : 'R'} ${z.strength}x`,
        color: z.kind === 'support' ? PALETTE.green : PALETTE.rose,
        style: z.strength >= 3 ? 'solid' : 'dashed',
      })),
      values: {
        nearestSupport: zones.filter((z) => z.kind === 'support')[0]?.price ?? null,
        nearestResistance: zones.filter((z) => z.kind === 'resistance').slice(-1)[0]?.price ?? null,
      },
      notes: zones.map((z) => `${z.kind} ${z.price} (${z.strength} touches)`),
    };
  },
};

// ── Previous day / week / month H/L ──────────────────────────────────────────
export const previousHighLowIndicator: IndicatorDef = {
  id: 'previous-hilow',
  name: 'Previous Day/Week/Month H/L',
  shortName: 'PDH/PDL',
  category: 'levels',
  placement: 'overlay',
  description: 'Prior period high, low and close — classic liquidity reference points.',
  params: [
    { key: 'day', label: 'Day', type: 'boolean', default: true },
    { key: 'week', label: 'Week', type: 'boolean', default: true },
    { key: 'month', label: 'Month', type: 'boolean', default: false },
  ],
  calculate(ctx, params) {
    const levels: IndicatorLevel[] = [];
    const values: Record<string, number | null> = {};
    const take = (period: 'D1' | 'W1' | 'MN1', key: 'day' | 'week' | 'month') => {
      if (params[key] === false) return;
      const agg = aggregateCandles(ctx.candles, period);
      const prev = agg[agg.length - 2];
      if (!prev) return;
      const prefix = period === 'D1' ? 'PD' : period === 'W1' ? 'PW' : 'PM';
      levels.push(
        { price: prev.high, label: `${prefix}H`, color: PALETTE.rose, style: 'dashed' },
        { price: prev.low, label: `${prefix}L`, color: PALETTE.green, style: 'dashed' },
        { price: prev.close, label: `${prefix}C`, color: PALETTE.slate, style: 'dotted' },
      );
      values[`${prefix}H`] = prev.high;
      values[`${prefix}L`] = prev.low;
      values[`${prefix}C`] = prev.close;
    };
    take('D1', 'day');
    take('W1', 'week');
    take('MN1', 'month');
    return { series: [], levels, values };
  },
};

// ── Supply & demand zones ────────────────────────────────────────────────────
export interface ZoneRect {
  fromTime: number;
  toTime: number;
  low: number;
  high: number;
  kind: 'supply' | 'demand';
  strength: number;
}

export function supplyDemandZones(candles: Candle[], deviationPercent = 2, maxZones = 6): ZoneRect[] {
  const pivots = zigzag(candles, deviationPercent);
  const zones: ZoneRect[] = [];
  const lastTime = candles[candles.length - 1]?.time ?? 0;
  for (let i = 0; i < pivots.length - 1; i++) {
    const p = pivots[i];
    const candle = candles[p.index];
    if (!candle) continue;
    const isSupply = p.kind === 'high';
    const bodyTop = Math.max(candle.open, candle.close);
    const bodyBottom = Math.min(candle.open, candle.close);
    zones.push({
      fromTime: candle.time,
      toTime: lastTime,
      low: isSupply ? bodyBottom : candle.low,
      high: isSupply ? candle.high : bodyTop,
      kind: isSupply ? 'supply' : 'demand',
      strength: 1,
    });
  }
  return zones.slice(-maxZones);
}

export const supplyDemandIndicator: IndicatorDef = {
  id: 'supply-demand',
  name: 'Supply & Demand Zones',
  shortName: 'S/D',
  category: 'levels',
  placement: 'overlay',
  description: 'Origin candles of impulses projected forward as supply/demand zones.',
  params: [
    { key: 'deviation', label: 'Swing deviation %', type: 'number', default: 2, min: 0.1, max: 20, step: 0.1 },
    { key: 'maxZones', label: 'Max zones', type: 'number', default: 6, min: 1, max: 20, step: 1 },
  ],
  calculate(ctx, params) {
    const zones = supplyDemandZones(ctx.candles, num(params, 'deviation', 2), Math.round(num(params, 'maxZones', 6)));
    const out: IndicatorZone[] = zones.map((z) => ({
      fromTime: z.fromTime,
      toTime: z.toTime,
      low: z.low,
      high: z.high,
      color: z.kind === 'supply' ? 'rgba(248,113,113,0.14)' : 'rgba(52,211,153,0.14)',
      label: z.kind === 'supply' ? 'Supply' : 'Demand',
    }));
    return {
      series: [],
      zones: out,
      values: {
        supply: zones.filter((z) => z.kind === 'supply').length,
        demand: zones.filter((z) => z.kind === 'demand').length,
      },
      notes: zones.slice(-4).map((z) => `${z.kind} ${z.low.toFixed(4)}–${z.high.toFixed(4)}`),
    };
  },
};

// ── Fair value gaps ──────────────────────────────────────────────────────────
export interface Fvg {
  time: number;
  low: number;
  high: number;
  direction: 'bullish' | 'bearish';
}

export function fairValueGaps(candles: Candle[], maxAge = 120): Fvg[] {
  const out: Fvg[] = [];
  const start = Math.max(2, candles.length - maxAge);
  for (let i = start; i < candles.length; i++) {
    const a = candles[i - 2];
    const c = candles[i];
    if (c.low > a.high) out.push({ time: candles[i - 1].time, low: a.high, high: c.low, direction: 'bullish' });
    else if (c.high < a.low) out.push({ time: candles[i - 1].time, low: c.high, high: a.low, direction: 'bearish' });
  }
  return out;
}

export const fvgIndicator: IndicatorDef = {
  id: 'fvg',
  name: 'Fair Value Gap',
  shortName: 'FVG',
  category: 'structure',
  placement: 'overlay',
  description: 'Three-candle imbalance where price gaps without overlapping wicks.',
  params: [{ key: 'maxAge', label: 'Max lookback bars', type: 'number', default: 80, min: 5, max: 500, step: 5 }],
  calculate(ctx, params) {
    const gaps = fairValueGaps(ctx.candles, Math.round(num(params, 'maxAge', 80)));
    const lastTime = ctx.candles[ctx.candles.length - 1]?.time ?? 0;
    return {
      series: [],
      zones: gaps.slice(-12).map((g) => ({
        fromTime: g.time,
        toTime: lastTime,
        low: g.low,
        high: g.high,
        color: g.direction === 'bullish' ? 'rgba(34,211,238,0.16)' : 'rgba(167,139,250,0.16)',
        label: g.direction === 'bullish' ? 'FVG ↑' : 'FVG ↓',
      })),
      values: { bullishGaps: gaps.filter((g) => g.direction === 'bullish').length, bearishGaps: gaps.filter((g) => g.direction === 'bearish').length },
      notes: gaps.slice(-3).map((g) => `${g.direction} FVG ${g.low.toFixed(4)}–${g.high.toFixed(4)}`),
    };
  },
};

// ── Order blocks ─────────────────────────────────────────────────────────────
export const orderBlockIndicator: IndicatorDef = {
  id: 'order-block',
  name: 'Order Blocks',
  shortName: 'OB',
  category: 'structure',
  placement: 'overlay',
  description: 'Last opposing candle before a displacement leg — institutional order-block heuristic.',
  params: [
    { key: 'deviation', label: 'Displacement deviation %', type: 'number', default: 1.5, min: 0.1, max: 20, step: 0.1 },
    { key: 'maxBlocks', label: 'Max blocks', type: 'number', default: 5, min: 1, max: 20, step: 1 },
  ],
  calculate(ctx, params) {
    const zones = supplyDemandZones(ctx.candles, num(params, 'deviation', 1.5), Math.round(num(params, 'maxBlocks', 5)));
    return {
      series: [],
      zones: zones.map((z) => ({
        fromTime: z.fromTime,
        toTime: z.toTime,
        low: z.low,
        high: z.high,
        color: z.kind === 'supply' ? 'rgba(251,113,133,0.18)' : 'rgba(45,212,191,0.18)',
        label: z.kind === 'supply' ? 'Bearish OB' : 'Bullish OB',
      })),
      values: { blocks: zones.length },
      notes: zones.slice(-3).map((z) => `${z.kind === 'supply' ? 'Bearish' : 'Bullish'} OB ${z.low.toFixed(4)}–${z.high.toFixed(4)}`),
    };
  },
};

// ── Liquidity zones (equal highs / lows) ─────────────────────────────────────
export const liquidityZonesIndicator: IndicatorDef = {
  id: 'liquidity-zones',
  name: 'Liquidity Zones',
  shortName: 'LIQ',
  category: 'structure',
  placement: 'overlay',
  description: 'Equal highs/lows and swing extremes where stop liquidity tends to pool.',
  params: [
    { key: 'deviation', label: 'Swing deviation %', type: 'number', default: 2, min: 0.1, max: 20, step: 0.1 },
    { key: 'tolerance', label: 'Equal-level tolerance %', type: 'number', default: 0.12, min: 0.01, max: 2, step: 0.01 },
  ],
  calculate(ctx, params) {
    const pivots = zigzag(ctx.candles, num(params, 'deviation', 2));
    const tol = num(params, 'tolerance', 0.12) / 100;
    const groups: Array<{ price: number; kind: 'high' | 'low'; count: number }> = [];
    for (const p of pivots) {
      const found = groups.find((g) => g.kind === p.kind && Math.abs(g.price - p.price) <= p.price * tol);
      if (found) {
        found.price = (found.price + p.price) / 2;
        found.count++;
      } else groups.push({ price: p.price, kind: p.kind, count: 1 });
    }
    const lastTime = ctx.candles[ctx.candles.length - 1]?.time ?? 0;
    const zones: IndicatorZone[] = groups
      .filter((g) => g.count >= 2)
      .map((g) => {
        const pad = g.price * 0.0008;
        return {
          fromTime: ctx.candles[Math.max(0, ctx.candles.length - 60)].time,
          toTime: lastTime,
          low: g.price - pad,
          high: g.price + pad,
          color: g.kind === 'high' ? 'rgba(251,191,36,0.20)' : 'rgba(96,165,250,0.20)',
          label: g.kind === 'high' ? 'Liquidity ↑' : 'Liquidity ↓',
        };
      });
    return {
      series: [],
      zones,
      values: { equalHighs: groups.filter((g) => g.kind === 'high' && g.count >= 2).length, equalLows: groups.filter((g) => g.kind === 'low' && g.count >= 2).length },
      notes: zones.map((z) => `${z.label} @ ${z.low.toFixed(4)}`),
    };
  },
};

// ── Dynamic S/R (MA based) ───────────────────────────────────────────────────
export const dynamicSRIndicator: IndicatorDef = {
  id: 'dynamic-sr',
  name: 'Dynamic Support & Resistance',
  shortName: 'DYN S/R',
  category: 'levels',
  placement: 'overlay',
  description: 'Fast/slow EMA pair acting as dynamic support and resistance.',
  params: [
    { key: 'fast', label: 'Fast EMA', type: 'number', default: 21, min: 2, max: 200, step: 1 },
    { key: 'slow', label: 'Slow EMA', type: 'number', default: 55, min: 3, max: 400, step: 1 },
  ],
  calculate(ctx, params) {
    const closes = ctx.candles.map((c) => c.close);
    const fast = ema(closes, Math.round(num(params, 'fast', 21)));
    const slow = ema(closes, Math.round(num(params, 'slow', 55)));
    return {
      series: [
        makeSeries(ctx.candles, fast, { id: 'dyn-fast', label: 'Dynamic support/resistance (fast)', color: PALETTE.cyan, lineStyle: 'dashed' }),
        makeSeries(ctx.candles, slow, { id: 'dyn-slow', label: 'Dynamic support/resistance (slow)', color: PALETTE.violet, lineStyle: 'dashed' }),
      ],
      values: { fast: lastNumber(fast), slow: lastNumber(slow) },
    };
  },
};

export const LEVEL_INDICATORS: IndicatorDef[] = [
  pivotPointsIndicator, fibonacciLevelsIndicator, autoSRIndicator, previousHighLowIndicator,
  supplyDemandIndicator, fvgIndicator, orderBlockIndicator, liquidityZonesIndicator, dynamicSRIndicator,
];

export type { Pivot };
