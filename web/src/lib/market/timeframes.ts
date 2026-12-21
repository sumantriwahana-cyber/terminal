import type { Timeframe } from '@/types/market';

export interface TimeframeDef {
  id: Timeframe;
  label: string;
  /** Duration of one bar in seconds. */
  seconds: number;
  group: 'seconds' | 'minutes' | 'hours' | 'days' | 'weeks' | 'months';
  /** Bar boundary alignment in seconds (fixed for most, calendar for W1/MN1). */
  calendar?: 'week' | 'month';
}

const SECOND = 1;
const MINUTE = 60;
const HOUR = 3600;
const DAY = 86400;

export const TIMEFRAMES: TimeframeDef[] = [
  { id: '1s', label: '1s', seconds: 1, group: 'seconds' },
  { id: '5s', label: '5s', seconds: 5, group: 'seconds' },
  { id: '10s', label: '10s', seconds: 10, group: 'seconds' },
  { id: '15s', label: '15s', seconds: 15, group: 'seconds' },
  { id: '30s', label: '30s', seconds: 30, group: 'seconds' },
  { id: 'M1', label: 'M1', seconds: MINUTE, group: 'minutes' },
  { id: 'M2', label: 'M2', seconds: 120 * SECOND, group: 'minutes' },
  { id: 'M3', label: 'M3', seconds: 180 * SECOND, group: 'minutes' },
  { id: 'M5', label: 'M5', seconds: 300 * SECOND, group: 'minutes' },
  { id: 'M10', label: 'M10', seconds: 600 * SECOND, group: 'minutes' },
  { id: 'M15', label: 'M15', seconds: 900 * SECOND, group: 'minutes' },
  { id: 'M30', label: 'M30', seconds: 1800 * SECOND, group: 'minutes' },
  { id: 'H1', label: 'H1', seconds: 1 * HOUR, group: 'hours' },
  { id: 'H2', label: 'H2', seconds: 2 * HOUR, group: 'hours' },
  { id: 'H3', label: 'H3', seconds: 3 * HOUR, group: 'hours' },
  { id: 'H4', label: 'H4', seconds: 4 * HOUR, group: 'hours' },
  { id: 'H6', label: 'H6', seconds: 6 * HOUR, group: 'hours' },
  { id: 'H8', label: 'H8', seconds: 8 * HOUR, group: 'hours' },
  { id: 'H12', label: 'H12', seconds: 12 * HOUR, group: 'hours' },
  { id: 'D1', label: 'D1', seconds: DAY, group: 'days' },
  { id: 'W1', label: 'W1', seconds: 7 * DAY, group: 'weeks', calendar: 'week' },
  { id: 'MN1', label: 'MN1', seconds: 30 * DAY, group: 'months', calendar: 'month' },
];

const BY_ID = new Map(TIMEFRAMES.map((t) => [t.id, t]));

export const DEFAULT_TIMEFRAME: Timeframe = 'M5';

export function isTimeframe(value: unknown): value is Timeframe {
  return typeof value === 'string' && BY_ID.has(value as Timeframe);
}

export function timeframeDef(tf: Timeframe): TimeframeDef {
  const def = BY_ID.get(tf);
  if (!def) throw new Error(`Unknown timeframe: ${tf}`);
  return def;
}

export function timeframeSeconds(tf: Timeframe): number {
  return timeframeDef(tf).seconds;
}

/** Seconds-bars are only meaningful for providers that stream sub-minute data. */
export function isSubMinute(tf: Timeframe): boolean {
  return timeframeDef(tf).group === 'seconds';
}

/**
 * Start of the bar containing `unixSeconds`, aligned to UTC.
 * Weekly bars start Monday 00:00 UTC, monthly bars start on day 1.
 */
export function barStart(tf: Timeframe, unixSeconds: number): number {
  const def = timeframeDef(tf);
  if (def.calendar === 'week') {
    const day = Math.floor(unixSeconds / DAY) * DAY;
    // 1970-01-01 was a Thursday → shift by 4 days to align to Monday.
    const dow = Math.floor(day / DAY + 4) % 7;
    return day - dow * DAY;
  }
  if (def.calendar === 'month') {
    const d = new Date(unixSeconds * 1000);
    return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1) / 1000;
  }
  return Math.floor(unixSeconds / def.seconds) * def.seconds;
}

/** Start of the bar that follows the one starting at `barStartTs`. */
export function nextBarStart(tf: Timeframe, barStartTs: number): number {
  const def = timeframeDef(tf);
  if (def.calendar === 'week') return barStartTs + 7 * DAY;
  if (def.calendar === 'month') {
    const d = new Date(barStartTs * 1000);
    return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1) / 1000;
  }
  return barStartTs + def.seconds;
}

/**
 * Aggregate candles from a lower timeframe to a higher one.
 * Only closed source bars should be passed in to avoid building a repainting bar.
 */
export function aggregateCandles(
  candles: { time: number; open: number; high: number; low: number; close: number; volume: number }[],
  target: Timeframe,
): { time: number; open: number; high: number; low: number; close: number; volume: number }[] {
  const out: { time: number; open: number; high: number; low: number; close: number; volume: number }[] = [];
  let current: (typeof out)[number] | null = null;
  for (const c of candles) {
    const start = barStart(target, c.time);
    if (!current || current.time !== start) {
      if (current) out.push(current);
      current = { time: start, open: c.open, high: c.high, low: c.low, close: c.close, volume: c.volume };
    } else {
      current.high = Math.max(current.high, c.high);
      current.low = Math.min(current.low, c.low);
      current.close = c.close;
      current.volume += c.volume;
    }
  }
  if (current) out.push(current);
  return out;
}

/** Drop the currently forming bar so that all analysis is closed-candle based. */
export function closedCandlesOnly<T extends { time: number }>(
  candles: T[],
  tf: Timeframe,
  nowMs: number = Date.now(),
): T[] {
  const nowSec = Math.floor(nowMs / 1000);
  const openBar = barStart(tf, nowSec);
  return candles.filter((c) => c.time < openBar);
}

export const TIMEFRAME_GROUPS = [
  { label: 'Seconds', ids: TIMEFRAMES.filter((t) => t.group === 'seconds').map((t) => t.id) },
  { label: 'Minutes', ids: TIMEFRAMES.filter((t) => t.group === 'minutes').map((t) => t.id) },
  { label: 'Hours', ids: TIMEFRAMES.filter((t) => t.group === 'hours').map((t) => t.id) },
  { label: 'Days', ids: ['D1'] as Timeframe[] },
  { label: 'Weeks', ids: ['W1'] as Timeframe[] },
  { label: 'Months', ids: ['MN1'] as Timeframe[] },
];
