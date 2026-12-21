import type { Timeframe } from '@/types/market';
import { httpJson, normaliseCandles, ProviderError, type MarketDataProvider } from './types';

const MULT: Partial<Record<Timeframe, { mult: number; span: 'minute' | 'hour' | 'day' | 'week' | 'month' }>> = {
  M1: { mult: 1, span: 'minute' },
  M5: { mult: 5, span: 'minute' },
  M15: { mult: 15, span: 'minute' },
  M30: { mult: 30, span: 'minute' },
  H1: { mult: 1, span: 'hour' },
  H4: { mult: 4, span: 'hour' },
  D1: { mult: 1, span: 'day' },
  W1: { mult: 1, span: 'week' },
  MN1: { mult: 1, span: 'month' },
};

const KEY = () => process.env.POLYGON_API_KEY?.trim() ?? '';

interface PgAggs {
  status?: string;
  error?: string;
  results?: Array<{ t: number; o: number; h: number; l: number; c: number; v: number }>;
}

export const polygonProvider: MarketDataProvider = {
  capabilities: {
    id: 'polygon',
    label: 'Polygon.io',
    status: 'DELAYED',
    assetClasses: ['stocks', 'indices', 'forex', 'crypto'],
    timeframes: Object.keys(MULT) as Timeframe[],
    configured: Boolean(KEY()),
    requiresKey: true,
    notes: 'US equities/indices/forex/crypto aggregates. Delayed on free plans; tickers use the X:/C:/I: prefixes.',
  },
  providerSymbol(meta) {
    return meta.providerSymbols.polygon;
  },
  async fetchCandles(meta, timeframe, limit, ctx) {
    const key = KEY();
    if (!key) throw new ProviderError('POLYGON_API_KEY not configured', 'NOT_CONFIGURED', false);
    const cfg = MULT[timeframe];
    if (!cfg) throw new ProviderError(`Polygon does not provide ${timeframe}`, 'UNSUPPORTED_TIMEFRAME', false);
    const ticker = meta.providerSymbols.polygon;
    if (!ticker) throw new ProviderError(`No Polygon ticker for ${meta.symbol}`, 'UNSUPPORTED_SYMBOL', false);
    const msPerBar: Record<string, number> = { minute: 60_000, hour: 3_600_000, day: 86_400_000, week: 604_800_000, month: 2_592_000_000 };
    const to = Date.now();
    const from = to - msPerBar[cfg.span] * cfg.mult * Math.min(limit + 5, 5000);
    const url = `https://api.polygon.io/v2/aggs/ticker/${encodeURIComponent(ticker)}/range/${cfg.mult}/${cfg.span}/${from}/${to}?adjusted=true&sort=asc&limit=50000&apiKey=${key}`;
    const data = await httpJson<PgAggs>(url, { timeoutMs: ctx?.timeoutMs });
    if (data.status === 'ERROR' || !data.results) throw new ProviderError(data.error ?? 'Polygon error', 'UPSTREAM');
    const rows = data.results.map((r) => ({
      time: Math.floor(r.t / 1000), open: r.o, high: r.h, low: r.l, close: r.c, volume: r.v,
    }));
    const candles = normaliseCandles(rows);
    if (!candles.length) throw new ProviderError('Polygon returned no candles', 'EMPTY');
    return candles.slice(-limit);
  },
  async fetchQuote(meta, ctx) {
    const key = KEY();
    if (!key) throw new ProviderError('POLYGON_API_KEY not configured', 'NOT_CONFIGURED', false);
    const ticker = meta.providerSymbols.polygon;
    if (!ticker) throw new ProviderError(`No Polygon ticker for ${meta.symbol}`, 'UNSUPPORTED_SYMBOL', false);
    const data = await httpJson<{
      status?: string;
      results?: Array<{ c: number; h: number; l: number; o: number; v: number; t: number }>;
    }>(
      `https://api.polygon.io/v2/aggs/ticker/${encodeURIComponent(ticker)}/prev?adjusted=true&apiKey=${key}`,
      { timeoutMs: ctx?.timeoutMs },
    );
    const r = data.results?.[0];
    if (!r) throw new ProviderError('Polygon prev close unavailable', 'EMPTY');
    return {
      bid: r.c, ask: r.c, last: r.c, high: r.h, low: r.l, volume: r.v,
      change: 0, changePercent: 0, time: r.t ? Math.floor(r.t / 1e6) : Date.now(),
    };
  },
};
