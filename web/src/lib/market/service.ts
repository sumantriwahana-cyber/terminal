import type {
  Candle,
  CandleResponse,
  DataStatus,
  MarketDataProviderId,
  MarketSnapshot,
  Quote,
  QuoteResponse,
  SymbolMeta,
  Timeframe,
} from '@/types/market';
import { requireSymbol, getSymbol } from './catalog';
import { aggregateCandles, isTimeframe } from './timeframes';
import { PROVIDERS, PROVIDER_IDS } from './providers';
import { ProviderError } from './providers/types';

export class MarketDataError extends Error {
  readonly code: string;
  readonly status: number;
  constructor(message: string, code = 'MARKET_DATA_ERROR', status = 502) {
    super(message);
    this.name = 'MarketDataError';
    this.code = code;
    this.status = status;
  }
}

const CACHE_TTL_MS = Number(process.env.MARKET_DATA_CACHE_TTL_MS ?? 2000);

interface CacheEntry<T> {
  value: T;
  expires: number;
}

const cache = new Map<string, CacheEntry<unknown>>();

function cacheGet<T>(key: string): T | undefined {
  const hit = cache.get(key);
  if (!hit) return undefined;
  if (hit.expires < Date.now()) {
    cache.delete(key);
    return undefined;
  }
  return hit.value as T;
}

function cacheSet<T>(key: string, value: T, ttl = CACHE_TTL_MS): void {
  if (cache.size > 800) {
    // Simple bound: drop the oldest third.
    const keys = [...cache.keys()].slice(0, 260);
    for (const k of keys) cache.delete(k);
  }
  cache.set(key, { value, expires: Date.now() + ttl });
}

export function clearMarketCache(): void {
  cache.clear();
}

/** Provider order configured through MARKET_DATA_PROVIDERS. */
export function providerChain(): MarketDataProviderId[] {
  const raw = (process.env.MARKET_DATA_PROVIDERS || 'synthetic').split(',').map((s) => s.trim()).filter(Boolean);
  const chain = raw.filter((id): id is MarketDataProviderId => PROVIDER_IDS.includes(id as MarketDataProviderId));
  if (!chain.includes('synthetic')) chain.push('synthetic');
  return chain;
}

/**
 * Higher timeframes we can synthesise from a lower timeframe when a provider
 * does not offer them natively (e.g. H4 from H1 on Yahoo).
 */
const AGGREGATION_SOURCE: Partial<Record<Timeframe, Timeframe>> = {
  M2: 'M1', M3: 'M1', M10: 'M1',
  H2: 'H1', H3: 'H1', H4: 'H1', H6: 'H1', H8: 'H1', H12: 'H1',
};

function supportsTimeframe(providerId: MarketDataProviderId, tf: Timeframe): boolean {
  const caps = PROVIDERS[providerId].capabilities;
  return caps.timeframes === 'all' || caps.timeframes.includes(tf);
}

export interface GetCandlesOptions {
  symbol: string;
  timeframe: Timeframe;
  limit?: number;
  /** Force a specific provider (used by diagnostics). */
  provider?: MarketDataProviderId;
  /** Bypass the in-memory cache. */
  fresh?: boolean;
}

export async function getCandles(opts: GetCandlesOptions): Promise<CandleResponse> {
  const meta = requireSymbol(opts.symbol);
  const timeframe = opts.timeframe;
  if (!isTimeframe(timeframe)) throw new MarketDataError(`Invalid timeframe ${timeframe}`, 'BAD_TIMEFRAME', 400);
  const limit = Math.max(10, Math.min(5000, opts.limit ?? 500));
  const cacheKey = `candles:${opts.provider ?? 'auto'}:${meta.symbol}:${timeframe}:${limit}`;
  if (!opts.fresh) {
    const hit = cacheGet<CandleResponse>(cacheKey);
    if (hit) return { ...hit, status: hit.status === 'SIMULATED' ? 'SIMULATED' : 'CACHED' };
  }

  const chain = opts.provider ? [opts.provider] : providerChain();
  const warnings: string[] = [];
  let lastError: unknown = null;

  for (const providerId of chain) {
    const provider = PROVIDERS[providerId];
    const caps = provider.capabilities;
    if (!caps.configured) {
      warnings.push(`${caps.label}: not configured`);
      continue;
    }
    if (!caps.assetClasses.includes(meta.assetClass)) {
      warnings.push(`${caps.label}: ${meta.assetClass} not covered`);
      continue;
    }
    if (!provider.providerSymbol(meta)) {
      warnings.push(`${caps.label}: no ticker mapping for ${meta.symbol}`);
      continue;
    }

    try {
      let candles: Candle[];
      if (supportsTimeframe(providerId, timeframe)) {
        candles = await provider.fetchCandles(meta, timeframe, limit);
      } else {
        const sourceTf = AGGREGATION_SOURCE[timeframe];
        if (!sourceTf || !supportsTimeframe(providerId, sourceTf)) {
          warnings.push(`${caps.label}: ${timeframe} not available`);
          continue;
        }
        const factor = Math.ceil(limit / 3) + 3;
        const base = await provider.fetchCandles(meta, sourceTf, Math.min(5000, limit * 4 + 20));
        candles = aggregateCandles(base, timeframe).slice(-Math.max(limit, factor));
        warnings.push(`${timeframe} aggregated from ${sourceTf} bars (${caps.label})`);
      }

      if (!candles.length) throw new ProviderError('Provider returned zero candles', 'EMPTY');

      const response: CandleResponse = {
        symbol: meta.symbol,
        timeframe,
        candles: candles.slice(-limit),
        status: caps.status,
        source: providerId,
        servedAt: Date.now(),
        warnings,
        streamable: providerId === 'mt5gateway',
      };
      cacheSet(cacheKey, response);
      return response;
    } catch (err) {
      lastError = err;
      warnings.push(`${caps.label}: ${err instanceof Error ? err.message : 'failed'}`);
    }
  }

  throw new MarketDataError(
    `No market data provider could serve ${meta.symbol} ${timeframe}. ${warnings.join(' | ') || ''} ${
      lastError instanceof Error ? `Last error: ${lastError.message}` : ''
    }`.trim(),
    'NO_PROVIDER',
    503,
  );
}

function buildQuote(meta: SymbolMeta, raw: {
  bid: number; ask: number; last: number; high: number; low: number; volume: number;
  change: number; changePercent: number; time: number;
}, status: DataStatus, source: string): Quote {
  const spread = Number((raw.ask - raw.bid).toFixed(Math.max(meta.digits, 2)));
  return {
    symbol: meta.symbol,
    bid: raw.bid,
    ask: raw.ask,
    last: raw.last,
    spread: spread > 0 ? spread : Math.max(meta.spreadTicks * meta.tickSize, meta.tickSize),
    change: raw.change,
    changePercent: raw.changePercent,
    high: raw.high,
    low: raw.low,
    volume: raw.volume,
    time: raw.time,
    status,
    source,
  };
}

export async function getQuote(symbolInput: string, opts: { fresh?: boolean } = {}): Promise<QuoteResponse> {
  const meta = requireSymbol(symbolInput);
  const cacheKey = `quote:${meta.symbol}`;
  if (!opts.fresh) {
    const hit = cacheGet<QuoteResponse>(cacheKey);
    if (hit) return hit;
  }
  const warnings: string[] = [];
  for (const providerId of providerChain()) {
    const provider = PROVIDERS[providerId];
    const caps = provider.capabilities;
    if (!caps.configured || !caps.assetClasses.includes(meta.assetClass) || !provider.providerSymbol(meta)) continue;
    try {
      const raw = await provider.fetchQuote(meta);
      if (![raw.bid, raw.ask, raw.last].every(Number.isFinite) || raw.bid <= 0 || raw.ask < raw.bid) {
        throw new ProviderError('Provider returned an invalid quote', 'BAD_QUOTE');
      }
      const response: QuoteResponse = { quote: buildQuote(meta, raw, caps.status, providerId), warnings };
      cacheSet(cacheKey, response, Math.min(CACHE_TTL_MS, 2000));
      return response;
    } catch (err) {
      warnings.push(`${caps.label}: ${err instanceof Error ? err.message : 'failed'}`);
    }
  }
  throw new MarketDataError(`No quote available for ${meta.symbol}: ${warnings.join(' | ')}`, 'NO_QUOTE', 503);
}

export async function getQuotes(symbols: string[]): Promise<QuoteResponse[]> {
  const unique = [...new Set(symbols.filter((s) => getSymbol(s)))].slice(0, 60);
  const settled = await Promise.allSettled(unique.map((s) => getQuote(s)));
  return settled
    .filter((r): r is PromiseFulfilledResult<QuoteResponse> => r.status === 'fulfilled')
    .map((r) => r.value);
}

export async function getSnapshot(
  symbol: string,
  timeframe: Timeframe,
  limit = 400,
  opts: { closedOnly?: boolean } = {},
): Promise<MarketSnapshot> {
  const meta = requireSymbol(symbol);
  const [candles, quoteRes] = await Promise.all([
    getCandles({ symbol, timeframe, limit }),
    getQuote(symbol),
  ]);
  let rows = candles.candles;
  if (opts.closedOnly) {
    const last = rows[rows.length - 1];
    const nowSec = Math.floor(Date.now() / 1000);
    // Drop the forming bar: a bar whose close time is still in the future.
    if (last) {
      const def = candles.timeframe;
      const span = def === 'W1' ? 7 * 86400 : def === 'MN1' ? 30 * 86400 : 0;
      if (span && last.time + span > nowSec) rows = rows.slice(0, -1);
      else if (!span) {
        const { timeframeSeconds } = await import('./timeframes');
        if (last.time + timeframeSeconds(candles.timeframe) > nowSec) rows = rows.slice(0, -1);
      }
    }
  }
  return {
    symbol: meta,
    timeframe,
    candles: rows,
    quote: quoteRes.quote,
    status: candles.status,
    source: candles.source,
    generatedAt: Date.now(),
    warnings: [...candles.warnings, ...quoteRes.warnings],
  };
}

export async function getMultiTimeframe(
  symbol: string,
  timeframes: Timeframe[],
  limit = 300,
): Promise<Record<string, CandleResponse>> {
  const results = await Promise.allSettled(
    timeframes.map(async (tf) => [tf, await getCandles({ symbol, timeframe: tf, limit })] as const),
  );
  const out: Record<string, CandleResponse> = {};
  for (const r of results) {
    if (r.status === 'fulfilled') out[r.value[0]] = r.value[1];
  }
  return out;
}

export interface ProviderStatusRow {
  id: MarketDataProviderId;
  label: string;
  configured: boolean;
  requiresKey: boolean;
  status: string;
  notes: string;
  timeframes: string[];
  inChain: boolean;
}

export function getProviderStatus(): ProviderStatusRow[] {
  const chain = providerChain();
  return PROVIDER_IDS.map((id) => {
    const caps = PROVIDERS[id].capabilities;
    return {
      id,
      label: caps.label,
      configured: caps.configured,
      requiresKey: caps.requiresKey,
      status: caps.status,
      notes: caps.notes,
      timeframes: caps.timeframes === 'all' ? ['all'] : caps.timeframes,
      inChain: chain.includes(id),
    };
  });
}
