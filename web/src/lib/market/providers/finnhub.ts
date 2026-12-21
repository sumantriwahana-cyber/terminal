import type { Timeframe } from '@/types/market';
import { httpJson, normaliseCandles, ProviderError, type MarketDataProvider } from './types';

const RESOLUTION: Partial<Record<Timeframe, string>> = {
  M1: '1', M5: '5', M15: '15', M30: '30', H1: '60', D1: 'D', W1: 'W', MN1: 'M',
};

const KEY = () => process.env.FINNHUB_API_KEY?.trim() ?? '';
const BASE = 'https://finnhub.io/api/v1';

interface FhCandles {
  s?: string;
  t?: number[];
  o?: number[];
  h?: number[];
  l?: number[];
  c?: number[];
  v?: number[];
  error?: string;
}

export const finnhubProvider: MarketDataProvider = {
  capabilities: {
    id: 'finnhub',
    label: 'Finnhub',
    status: 'DELAYED',
    assetClasses: ['stocks', 'forex', 'crypto'],
    timeframes: Object.keys(RESOLUTION) as Timeframe[],
    configured: Boolean(KEY()),
    requiresKey: true,
    notes: 'Stock/forex/crypto candles require a paid Finnhub plan; resolution limited to 1/5/15/30/60 minutes plus D/W/M.',
  },
  providerSymbol(meta) {
    return meta.providerSymbols.finnhub;
  },
  async fetchCandles(meta, timeframe, limit, ctx) {
    const key = KEY();
    if (!key) throw new ProviderError('FINNHUB_API_KEY not configured', 'NOT_CONFIGURED', false);
    const resolution = RESOLUTION[timeframe];
    if (!resolution) throw new ProviderError(`Finnhub does not provide ${timeframe}`, 'UNSUPPORTED_TIMEFRAME', false);
    const symbol = meta.providerSymbols.finnhub;
    if (!symbol) throw new ProviderError(`No Finnhub ticker for ${meta.symbol}`, 'UNSUPPORTED_SYMBOL', false);
    const secondsPerBar: Record<string, number> = { '1': 60, '5': 300, '15': 900, '30': 1800, '60': 3600, D: 86400, W: 604800, M: 2592000 };
    const to = Math.floor(Date.now() / 1000);
    const from = to - secondsPerBar[resolution] * Math.min(limit + 10, 5000);
    const data = await httpJson<FhCandles>(
      `${BASE}/crypto/candle?symbol=${encodeURIComponent(symbol)}&resolution=${resolution}&from=${from}&to=${to}&token=${key}`,
      { timeoutMs: ctx?.timeoutMs },
    );
    if (data.s === 'no_data' || data.error || !data.t) {
      throw new ProviderError(data.error ?? 'Finnhub returned no candles', 'EMPTY');
    }
    const rows = data.t.map((t, i) => ({
      time: t,
      open: data.o?.[i] ?? NaN,
      high: data.h?.[i] ?? NaN,
      low: data.l?.[i] ?? NaN,
      close: data.c?.[i] ?? NaN,
      volume: data.v?.[i] ?? 0,
    }));
    const candles = normaliseCandles(rows);
    if (!candles.length) throw new ProviderError('Finnhub returned no candles', 'EMPTY');
    return candles.slice(-limit);
  },
  async fetchQuote(meta, ctx) {
    const key = KEY();
    if (!key) throw new ProviderError('FINNHUB_API_KEY not configured', 'NOT_CONFIGURED', false);
    const symbol = meta.providerSymbols.finnhub;
    if (!symbol) throw new ProviderError(`No Finnhub ticker for ${meta.symbol}`, 'UNSUPPORTED_SYMBOL', false);
    const data = await httpJson<{ c?: number; h?: number; l?: number; pc?: number; t?: number }>(
      `${BASE}/quote?symbol=${encodeURIComponent(symbol)}&token=${key}`,
      { timeoutMs: ctx?.timeoutMs },
    );
    if (!data.c) throw new ProviderError('Finnhub quote missing price', 'EMPTY');
    const change = data.c - (data.pc ?? data.c);
    return {
      bid: data.c,
      ask: data.c,
      last: data.c,
      high: data.h ?? data.c,
      low: data.l ?? data.c,
      volume: 0,
      change,
      changePercent: data.pc ? (change / data.pc) * 100 : 0,
      time: (data.t ?? Math.floor(Date.now() / 1000)) * 1000,
    };
  },
};
