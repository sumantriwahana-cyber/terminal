import type { Timeframe } from '@/types/market';
import { httpJson, normaliseCandles, ProviderError, type MarketDataProvider } from './types';

const INTERVAL: Partial<Record<Timeframe, string>> = {
  '1s': '1s',
  '5s': '5s',
  '10s': '10s',
  '15s': '15s',
  '30s': '30s',
  M1: '1min',
  M5: '5min',
  M15: '15min',
  M30: '30min',
  H1: '1h',
  H2: '2h',
  H4: '4h',
  H8: '8h',
  D1: '1day',
  W1: '1week',
  MN1: '1month',
};

const KEY = () => process.env.TWELVEDATA_API_KEY?.trim() ?? '';
const BASE = 'https://api.twelvedata.com';

interface TdSeries {
  status?: string;
  message?: string;
  values?: Array<{ datetime: string; open: string; high: string; low: string; close: string; volume?: string }>;
}

export const twelveDataProvider: MarketDataProvider = {
  capabilities: {
    id: 'twelvedata',
    label: 'Twelve Data',
    status: 'DELAYED',
    assetClasses: ['forex', 'metals', 'indices', 'crypto', 'stocks', 'commodities'],
    timeframes: Object.keys(INTERVAL) as Timeframe[],
    configured: Boolean(KEY()),
    requiresKey: true,
    notes: 'Delayed on the free plan; real-time requires a paid subscription. Good forex/metals coverage (XAU/USD).',
  },
  providerSymbol(meta) {
    return meta.providerSymbols.twelvedata;
  },
  async fetchCandles(meta, timeframe, limit, ctx) {
    const key = KEY();
    if (!key) throw new ProviderError('TWELVEDATA_API_KEY not configured', 'NOT_CONFIGURED', false);
    const symbol = meta.providerSymbols.twelvedata;
    const interval = INTERVAL[timeframe];
    if (!symbol) throw new ProviderError(`No Twelve Data ticker for ${meta.symbol}`, 'UNSUPPORTED_SYMBOL', false);
    if (!interval) throw new ProviderError(`Twelve Data does not provide ${timeframe}`, 'UNSUPPORTED_TIMEFRAME', false);
    const url = `${BASE}/time_series?symbol=${encodeURIComponent(symbol)}&interval=${interval}&outputsize=${Math.min(5000, limit)}&apikey=${key}&timezone=UTC`;
    const data = await httpJson<TdSeries>(url, { timeoutMs: ctx?.timeoutMs });
    if (data.status === 'error' || !data.values) {
      throw new ProviderError(data.message ?? 'Twelve Data error', 'UPSTREAM');
    }
    const rows = data.values.map((v) => ({
      time: Math.floor(new Date(`${v.datetime.replace(' ', 'T')}Z`).getTime() / 1000),
      open: Number(v.open),
      high: Number(v.high),
      low: Number(v.low),
      close: Number(v.close),
      volume: Number(v.volume ?? 0),
    }));
    const candles = normaliseCandles(rows);
    if (!candles.length) throw new ProviderError('Twelve Data returned no candles', 'EMPTY');
    return candles.slice(-limit);
  },
  async fetchQuote(meta, ctx) {
    const key = KEY();
    if (!key) throw new ProviderError('TWELVEDATA_API_KEY not configured', 'NOT_CONFIGURED', false);
    const symbol = meta.providerSymbols.twelvedata;
    if (!symbol) throw new ProviderError(`No Twelve Data ticker for ${meta.symbol}`, 'UNSUPPORTED_SYMBOL', false);
    const data = await httpJson<Record<string, string>>(
      `${BASE}/quote?symbol=${encodeURIComponent(symbol)}&apikey=${key}`,
      { timeoutMs: ctx?.timeoutMs },
    );
    if ((data as { status?: string }).status === 'error') {
      throw new ProviderError((data as { message?: string }).message ?? 'Twelve Data error', 'UPSTREAM');
    }
    const last = Number(data.close);
    const prev = Number(data.previous_close);
    const spread = Math.max(0, (Number(data.ask) || last) - (Number(data.bid) || last));
    return {
      bid: Number(data.bid) || last - spread / 2,
      ask: Number(data.ask) || last + spread / 2,
      last,
      high: Number(data.high) || last,
      low: Number(data.low) || last,
      volume: Number(data.volume) || 0,
      change: last - prev,
      changePercent: prev ? ((last - prev) / prev) * 100 : 0,
      time: Date.now(),
    };
  },
};
