import type { MarketDataProviderId, SymbolMeta, Timeframe } from '@/types/market';

export interface ProviderContext {
  /** Milliseconds allowed for a single upstream HTTP request. */
  timeoutMs?: number;
  signal?: AbortSignal;
}

export interface ProviderCapabilities {
  id: MarketDataProviderId;
  label: string;
  /** What freshness the provider can deliver, as configured. */
  status: 'LIVE' | 'DELAYED' | 'SIMULATED';
  assetClasses: SymbolMeta['assetClass'][];
  timeframes: 'all' | Timeframe[];
  /** True when upstream credentials are present/valid enough to attempt calls. */
  configured: boolean;
  requiresKey: boolean;
  notes: string;
}

/**
 * Every adapter must resolve provider-specific tickers from the catalogue.
 * Returning `undefined` means "this provider cannot serve this symbol".
 */
export interface MarketDataProvider {
  capabilities: ProviderCapabilities;
  providerSymbol(meta: SymbolMeta): string | undefined;
  fetchCandles(
    meta: SymbolMeta,
    timeframe: Timeframe,
    limit: number,
    ctx?: ProviderContext,
  ): Promise<Array<{ time: number; open: number; high: number; low: number; close: number; volume: number }>>;
  fetchQuote(meta: SymbolMeta, ctx?: ProviderContext): Promise<{
    bid: number;
    ask: number;
    last: number;
    high: number;
    low: number;
    volume: number;
    change: number;
    changePercent: number;
    time: number;
  }>;
}

export class ProviderError extends Error {
  readonly code: string;
  readonly retryable: boolean;
  constructor(message: string, code = 'PROVIDER_ERROR', retryable = true) {
    super(message);
    this.name = 'ProviderError';
    this.code = code;
    this.retryable = retryable;
  }
}

export async function httpJson<T = unknown>(
  url: string,
  init: RequestInit & { timeoutMs?: number } = {},
): Promise<T> {
  const { timeoutMs = 8000, ...rest } = init;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      ...rest,
      signal: controller.signal,
      headers: {
        accept: 'application/json',
        'user-agent': 'QuantumAITerminal/1.0 (+https://quantum.ai)',
        ...(rest.headers ?? {}),
      },
      cache: 'no-store',
    });
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      throw new ProviderError(`HTTP ${res.status} from ${new URL(url).host}: ${body.slice(0, 180)}`, `HTTP_${res.status}`);
    }
    return (await res.json()) as T;
  } catch (err) {
    if (err instanceof ProviderError) throw err;
    if (err instanceof Error && err.name === 'AbortError') {
      throw new ProviderError(`Request timeout after ${timeoutMs}ms`, 'TIMEOUT');
    }
    throw new ProviderError(err instanceof Error ? err.message : 'Network error', 'NETWORK');
  } finally {
    clearTimeout(timer);
  }
}

/** Normalise, de-duplicate and sort candles ascending by time. */
export function normaliseCandles(
  rows: Array<{ time: number; open: number; high: number; low: number; close: number; volume?: number }>,
): Array<{ time: number; open: number; high: number; low: number; close: number; volume: number }> {
  const map = new Map<number, { time: number; open: number; high: number; low: number; close: number; volume: number }>();
  for (const r of rows) {
    const time = Math.floor(Number(r.time));
    const open = Number(r.open);
    const high = Number(r.high);
    const low = Number(r.low);
    const close = Number(r.close);
    if (![time, open, high, low, close].every(Number.isFinite)) continue;
    if (high < low) continue;
    map.set(time, { time, open, high, low, close, volume: Number(r.volume) || 0 });
  }
  return [...map.values()].sort((a, b) => a.time - b.time);
}
