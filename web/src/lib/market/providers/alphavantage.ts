import type { Timeframe } from '@/types/market';
import { httpJson, normaliseCandles, ProviderError, type MarketDataProvider } from './types';

const INTERVAL: Partial<Record<Timeframe, string>> = {
  M1: '1min', M5: '5min', M15: '15min', M30: '30min', H1: '60min',
};

const KEY = () => process.env.ALPHAVANTAGE_API_KEY?.trim() ?? '';
const BASE = 'https://www.alphavantage.co/query';

const FUNCTION_BY_CLASS: Partial<Record<string, string>> = {
  forex: 'FX_INTRADAY',
  crypto: 'CRYPTO_INTRADAY',
  stocks: 'TIME_SERIES_INTRADAY',
};

export const alphaVantageProvider: MarketDataProvider = {
  capabilities: {
    id: 'alphavantage',
    label: 'Alpha Vantage',
    status: 'DELAYED',
    assetClasses: ['forex', 'crypto', 'stocks'],
    timeframes: Object.keys(INTERVAL) as Timeframe[],
    configured: Boolean(KEY()),
    requiresKey: true,
    notes: 'Intraday FX, crypto and equity bars. Very tight free-tier rate limits; D1/W1/MN1 not implemented for this adapter.',
  },
  providerSymbol(meta) {
    return meta.providerSymbols.alphavantage ?? (meta.assetClass === 'stocks' ? meta.symbol : undefined);
  },
  async fetchCandles(meta, timeframe, limit, ctx) {
    const key = KEY();
    if (!key) throw new ProviderError('ALPHAVANTAGE_API_KEY not configured', 'NOT_CONFIGURED', false);
    const interval = INTERVAL[timeframe];
    if (!interval) throw new ProviderError(`Alpha Vantage adapter supports ${Object.keys(INTERVAL).join(', ')} only`, 'UNSUPPORTED_TIMEFRAME', false);
    const fn = FUNCTION_BY_CLASS[meta.assetClass];
    if (!fn) throw new ProviderError(`Alpha Vantage adapter does not support ${meta.assetClass}`, 'UNSUPPORTED_SYMBOL', false);
    const ticker = meta.providerSymbols.alphavantage;
    if (!ticker) throw new ProviderError(`No Alpha Vantage ticker for ${meta.symbol}`, 'UNSUPPORTED_SYMBOL', false);

    let url: string;
    if (fn === 'FX_INTRADAY') {
      const [from, to] = ticker.includes('/') ? ticker.split('/') : [ticker.slice(0, 3), ticker.slice(3, 6)];
      url = `${BASE}?function=FX_INTRADAY&from_symbol=${from}&to_symbol=${to}&interval=${interval}&outputsize=full&apikey=${key}`;
    } else if (fn === 'CRYPTO_INTRADAY') {
      const [from, to] = ticker.includes('/') ? ticker.split('/') : [ticker.slice(0, 3), ticker.slice(3)];
      url = `${BASE}?function=CRYPTO_INTRADAY&symbol=${from}&market=${to}&interval=${interval}&outputsize=full&apikey=${key}`;
    } else {
      url = `${BASE}?function=TIME_SERIES_INTRADAY&symbol=${ticker}&interval=${interval}&outputsize=full&apikey=${key}`;
    }

    const data = await httpJson<Record<string, unknown>>(url, { timeoutMs: ctx?.timeoutMs });
    const seriesKey = Object.keys(data).find((k) => k.toLowerCase().includes('time series'));
    if (!seriesKey) {
      const note = (data.Note ?? data.Information ?? data['Error Message']) as string | undefined;
      throw new ProviderError(note ?? 'Alpha Vantage returned no series', 'UPSTREAM');
    }
    const series = data[seriesKey] as Record<string, Record<string, string>>;
    const rows = Object.entries(series).map(([dt, v]) => ({
      time: Math.floor(new Date(`${dt.replace(' ', 'T')}Z`).getTime() / 1000),
      open: Number(v['1. open']),
      high: Number(v['2. high']),
      low: Number(v['3. low']),
      close: Number(v['4. close']),
      volume: Number(v['5. volume'] ?? v['6. volume'] ?? 0),
    }));
    const candles = normaliseCandles(rows);
    if (!candles.length) throw new ProviderError('Alpha Vantage returned no candles', 'EMPTY');
    return candles.slice(-limit);
  },
  async fetchQuote(meta, ctx) {
    const candles = await this.fetchCandles(meta, 'M1', 2, ctx);
    const last = candles[candles.length - 1];
    const prev = candles[candles.length - 2] ?? last;
    const change = last.close - prev.close;
    return {
      bid: last.close, ask: last.close, last: last.close,
      high: last.high, low: last.low, volume: last.volume,
      change, changePercent: prev.close ? (change / prev.close) * 100 : 0, time: Date.now(),
    };
  },
};
