import type { Timeframe } from '@/types/market';
import { httpJson, normaliseCandles, ProviderError, type MarketDataProvider } from './types';

/**
 * Adapter for the MetaTrader 5 gateway that ships with this repository
 * (`backend/mt5_gateway`, a Python service running next to a Windows MT5
 * terminal). The browser never talks to MT5 directly — it cannot. All access
 * is server-to-server with a bearer token.
 */
const BASE = () => process.env.MT5_GATEWAY_URL?.trim().replace(/\/$/, '') ?? '';
const TOKEN = () => process.env.MT5_GATEWAY_TOKEN?.trim() ?? '';

/** The gateway accepts M1..MN1 only. */
export const MT5_TIMEFRAMES: Timeframe[] = ['M1', 'M5', 'M15', 'M30', 'H1', 'H4', 'D1', 'W1', 'MN1'];

interface GatewayCandle {
  time: number; // ms
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

function authHeaders(): Record<string, string> {
  const token = TOKEN();
  if (!token) throw new ProviderError('MT5_GATEWAY_TOKEN not configured', 'NOT_CONFIGURED', false);
  return { authorization: `Bearer ${token}` };
}

export const mt5GatewayProvider: MarketDataProvider = {
  capabilities: {
    id: 'mt5gateway',
    label: 'MetaTrader 5 gateway (broker feed)',
    status: 'LIVE',
    assetClasses: ['forex', 'metals', 'indices', 'crypto', 'stocks', 'commodities'],
    timeframes: MT5_TIMEFRAMES,
    configured: Boolean(BASE() && TOKEN()),
    requiresKey: true,
    notes:
      'Live tick and bar data straight from your broker terminal via the Python gateway. Requires MT5_GATEWAY_URL and MT5_GATEWAY_TOKEN; the gateway must be running next to the terminal.',
  },
  providerSymbol(meta) {
    return meta.providerSymbols.mt5gateway ?? meta.symbol;
  },
  async fetchCandles(meta, timeframe, limit, ctx) {
    if (!BASE()) throw new ProviderError('MT5_GATEWAY_URL not configured', 'NOT_CONFIGURED', false);
    if (!MT5_TIMEFRAMES.includes(timeframe)) {
      throw new ProviderError(`MT5 gateway cannot serve ${timeframe}`, 'UNSUPPORTED_TIMEFRAME', false);
    }
    const symbol = meta.providerSymbols.mt5gateway ?? meta.symbol;
    const url = `${BASE()}/api/v1/candles?symbol=${encodeURIComponent(symbol)}&timeframe=${timeframe}&limit=${Math.min(500, limit)}`;
    const data = await httpJson<GatewayCandle[]>(url, { headers: authHeaders(), timeoutMs: ctx?.timeoutMs });
    if (!Array.isArray(data)) throw new ProviderError('Unexpected MT5 gateway payload', 'BAD_PAYLOAD');
    const rows = data.map((c) => ({
      // Gateway timestamps are milliseconds.
      time: Math.floor((c.time > 1e11 ? c.time : c.time * 1000) / 1000),
      open: c.open, high: c.high, low: c.low, close: c.close, volume: c.volume,
    }));
    const candles = normaliseCandles(rows);
    if (!candles.length) throw new ProviderError('MT5 gateway returned no candles', 'EMPTY');
    return candles.slice(-limit);
  },
  async fetchQuote(meta, ctx) {
    if (!BASE()) throw new ProviderError('MT5_GATEWAY_URL not configured', 'NOT_CONFIGURED', false);
    const symbol = meta.providerSymbols.mt5gateway ?? meta.symbol;
    const tick = await httpJson<Record<string, number | string>>(
      `${BASE()}/api/v1/tick?symbol=${encodeURIComponent(symbol)}`,
      { headers: authHeaders(), timeoutMs: ctx?.timeoutMs },
    );
    const bid = Number(tick.bid);
    const ask = Number(tick.ask);
    const last = Number(tick.last) || (bid + ask) / 2;
    if (!Number.isFinite(bid) || !Number.isFinite(ask) || ask < bid) {
      throw new ProviderError('MT5 gateway returned an invalid tick', 'BAD_PAYLOAD');
    }
    const day = await this.fetchCandles(meta, 'D1', 2, ctx);
    const today = day[day.length - 1];
    const prevClose = day[day.length - 2]?.close ?? last;
    const change = last - prevClose;
    return {
      bid,
      ask,
      last,
      high: today ? Math.max(today.high, last) : last,
      low: today ? Math.min(today.low, last) : last,
      volume: today?.volume ?? 0,
      change,
      changePercent: prevClose ? (change / prevClose) * 100 : 0,
      time: Number(tick.timestamp_ms ?? tick.time ?? Date.now()),
    };
  },
};

export interface GatewayHealth {
  reachable: boolean;
  connected: boolean;
  mode?: string;
  latencyMs: number;
  message: string;
}

/** Probes `/health` on the gateway (unauthenticated endpoint). */
export async function probeMt5Gateway(timeoutMs = 2500): Promise<GatewayHealth> {
  if (!BASE()) return { reachable: false, connected: false, latencyMs: 0, message: 'MT5_GATEWAY_URL not configured' };
  const started = Date.now();
  try {
    await httpJson(`${BASE()}/health`, { timeoutMs });
    const status = await httpJson<{ health?: { connected?: boolean; mode?: string } }>(`${BASE()}/api/v1/status`, {
      headers: authHeaders(),
      timeoutMs,
    }).catch(() => null);
    return {
      reachable: true,
      connected: Boolean(status?.health?.connected),
      mode: status?.health?.mode,
      latencyMs: Date.now() - started,
      message: status ? 'Gateway reachable' : 'Gateway reachable, status call failed (check token)',
    };
  } catch (err) {
    return {
      reachable: false,
      connected: false,
      latencyMs: Date.now() - started,
      message: err instanceof Error ? err.message : 'Gateway unreachable',
    };
  }
}
