import type { Candle } from '@/types/market';
import type { IndicatorSeries, SeriesPoint, SeriesStyle } from './types';
import type { Nullable } from './math';

export const PALETTE = {
  cyan: '#22d3ee',
  blue: '#60a5fa',
  violet: '#a78bfa',
  amber: '#fbbf24',
  orange: '#fb923c',
  rose: '#fb7185',
  green: '#34d399',
  red: '#f87171',
  teal: '#2dd4bf',
  slate: '#94a3b8',
  pink: '#f472b6',
  lime: '#a3e635',
  yellow: '#facc15',
  sky: '#38bdf8',
  indigo: '#818cf8',
} as const;

export type SourceName = 'close' | 'open' | 'high' | 'low' | 'hl2' | 'hlc3' | 'ohlc4' | 'volume';

export const SOURCE_OPTIONS: Array<{ value: string; label: string }> = [
  { value: 'close', label: 'Close' },
  { value: 'open', label: 'Open' },
  { value: 'high', label: 'High' },
  { value: 'low', label: 'Low' },
  { value: 'hl2', label: '(H+L)/2' },
  { value: 'hlc3', label: '(H+L+C)/3' },
  { value: 'ohlc4', label: '(O+H+L+C)/4' },
];

export function sourceSeries(candles: Candle[], source: SourceName = 'close'): number[] {
  switch (source) {
    case 'open': return candles.map((c) => c.open);
    case 'high': return candles.map((c) => c.high);
    case 'low': return candles.map((c) => c.low);
    case 'hl2': return candles.map((c) => (c.high + c.low) / 2);
    case 'hlc3': return candles.map((c) => (c.high + c.low + c.close) / 3);
    case 'ohlc4': return candles.map((c) => (c.open + c.high + c.low + c.close) / 4);
    case 'volume': return candles.map((c) => c.volume);
    default: return candles.map((c) => c.close);
  }
}

export function times(candles: Candle[]): number[] {
  return candles.map((c) => c.time);
}

export function toPoints(candles: Candle[], values: Nullable): SeriesPoint[] {
  return candles.map((c, i) => {
    const v = values[i];
    return { time: c.time, value: v === null || v === undefined || !Number.isFinite(v) ? null : Number(v) };
  });
}

export function makeSeries(
  candles: Candle[],
  values: Nullable,
  opts: {
    id: string;
    label: string;
    color: string;
    pane?: 'overlay' | 'pane';
    style?: SeriesStyle;
    lineWidth?: 1 | 2 | 3 | 4;
    lineStyle?: 'solid' | 'dashed' | 'dotted';
  },
): IndicatorSeries {
  return {
    id: opts.id,
    label: opts.label,
    color: opts.color,
    pane: opts.pane ?? 'overlay',
    style: opts.style ?? 'line',
    lineWidth: opts.lineWidth,
    lineStyle: opts.lineStyle,
    data: toPoints(candles, values),
  };
}

export function num(params: Record<string, number | string | boolean>, key: string, fallback: number): number {
  const v = params[key];
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : fallback;
}

export function str(params: Record<string, number | string | boolean>, key: string, fallback: string): string {
  const v = params[key];
  return typeof v === 'string' && v.length ? v : fallback;
}

export function bool(params: Record<string, number | string | boolean>, key: string, fallback = false): boolean {
  const v = params[key];
  return typeof v === 'boolean' ? v : fallback;
}

/** Candle body / range helpers reused by patterns and structure modules. */
export function body(c: Candle): number {
  return Math.abs(c.close - c.open);
}

export function rangeOf(c: Candle): number {
  return Math.max(c.high - c.low, Number.EPSILON);
}

export function upperWick(c: Candle): number {
  return c.high - Math.max(c.open, c.close);
}

export function lowerWick(c: Candle): number {
  return Math.min(c.open, c.close) - c.low;
}

export function isBull(c: Candle): boolean {
  return c.close >= c.open;
}
