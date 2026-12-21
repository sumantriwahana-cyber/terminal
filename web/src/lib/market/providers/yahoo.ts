import type { Timeframe } from '@/types/market';
import { httpJson, normaliseCandles, ProviderError, type MarketDataProvider } from './types';

const INTERVAL: Partial<Record<Timeframe, { interval: string; range: string }>> = {
  M1: { interval: '1m', range: '7d' },
  M5: { interval: '5m', range: '1mo' },
  M15: { interval: '15m', range: '1mo' },
  M30: { interval: '30m', range: '2mo' },
  H1: { interval: '60m', range: '6mo' },
  D1: { interval: '1d', range: '3y' },
  W1: { interval: '1wk', range: '10y' },
  MN1: { interval: '1mo', range: 'max' },
};

interface YahooChart {
  chart?: {
    result?: Array<{
      meta?: { regularMarketPrice?: number; previousClose?: number; chartPreviousClose?: number };
      timestamp?: number[];
      indicators?: {
        quote?: Array<{
          open?: Array<number | null>;
          high?: Array<number | null>;
          low?: Array<number | null>;
          close?: Array<number | null>;
          volume?: Array<number | null>;
        }>;
      };
    }>;
    error?: { description?: string } | null;
  };
}

const BASE = process.env.YAHOO_BASE_URL?.trim() || 'https://query1.finance.yahoo.com';

async function chart(ticker: string, interval: string, range: string, timeoutMs = 8000) {
  const url = `${BASE}/v8/finance/chart/${encodeURIComponent(ticker)}?interval=${interval}&range=${range}&includePrePost=false`;
  const data = await httpJson<YahooChart>(url, { timeoutMs });
  const result = data.chart?.result?.[0];
  if (!result) throw new ProviderError(data.chart?.error?.description ?? 'No chart data', 'NO_DATA');
  return result;
}

export const yahooProvider: MarketDataProvider = {
  capabilities: {
    id: 'yahoo',
    label: 'Yahoo Finance (public chart API)',
    status: 'DELAYED',
    assetClasses: ['forex', 'metals', 'indices', 'crypto', 'stocks', 'commodities'],
    timeframes: Object.keys(INTERVAL) as Timeframe[],
    configured: true,
    requiresKey: false,
    notes:
      'Free public endpoint, typically delayed 15+ minutes, unofficial and rate-limited. Sub-minute and 2/3/10m, 2–12h timeframes are not offered.',
  },
  providerSymbol(meta) {
    return meta.providerSymbols.yahoo;
  },
  async fetchCandles(meta, timeframe, limit, ctx) {
    const ticker = meta.providerSymbols.yahoo;
    if (!ticker) throw new ProviderError(`No Yahoo ticker mapped for ${meta.symbol}`, 'UNSUPPORTED_SYMBOL', false);
    const cfg = INTERVAL[timeframe];
    if (!cfg) throw new ProviderError(`Yahoo does not provide ${timeframe} bars`, 'UNSUPPORTED_TIMEFRAME', false);
    const result = await chart(ticker, cfg.interval, cfg.range, ctx?.timeoutMs);
    const ts = result.timestamp ?? [];
    const q = result.indicators?.quote?.[0] ?? {};
    const rows = ts.map((t, i) => ({
      time: t,
      open: q.open?.[i] ?? NaN,
      high: q.high?.[i] ?? NaN,
      low: q.low?.[i] ?? NaN,
      close: q.close?.[i] ?? NaN,
      volume: q.volume?.[i] ?? 0,
    }));
    const candles = normaliseCandles(rows);
    if (!candles.length) throw new ProviderError('Yahoo returned no usable candles', 'EMPTY');
    return candles.slice(-limit);
  },
  async fetchQuote(meta, ctx) {
    const ticker = meta.providerSymbols.yahoo;
    if (!ticker) throw new ProviderError(`No Yahoo ticker mapped for ${meta.symbol}`, 'UNSUPPORTED_SYMBOL', false);
    const result = await chart(ticker, '1d', '5d', ctx?.timeoutMs);
    const metaInfo = result.meta ?? {};
    const q = result.indicators?.quote?.[0] ?? {};
    const closes = (q.close ?? []).filter((v): v is number => typeof v === 'number');
    const last = metaInfo.regularMarketPrice ?? closes[closes.length - 1];
    if (!Number.isFinite(last)) throw new ProviderError('Yahoo quote missing price', 'EMPTY');
    const prevClose = metaInfo.chartPreviousClose ?? metaInfo.previousClose ?? closes[closes.length - 2] ?? last;
    const highs = (q.high ?? []).filter((v): v is number => typeof v === 'number');
    const lows = (q.low ?? []).filter((v): v is number => typeof v === 'number');
    const vols = (q.volume ?? []).filter((v): v is number => typeof v === 'number');
    const change = last - prevClose;
    return {
      bid: last,
      ask: last,
      last,
      high: highs[highs.length - 1] ?? last,
      low: lows[lows.length - 1] ?? last,
      volume: vols[vols.length - 1] ?? 0,
      change,
      changePercent: prevClose ? (change / prevClose) * 100 : 0,
      time: Date.now(),
    };
  },
};
