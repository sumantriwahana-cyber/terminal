/**
 * Shared market-domain types. These are used by the server (provider adapters,
 * indicator engine, scanner, backtester) and by the browser (chart, panels).
 */

export type Timeframe =
  | '1s' | '5s' | '10s' | '15s' | '30s'
  | 'M1' | 'M2' | 'M3' | 'M5' | 'M10' | 'M15' | 'M30'
  | 'H1' | 'H2' | 'H3' | 'H4' | 'H6' | 'H8' | 'H12'
  | 'D1' | 'W1' | 'MN1';

export type AssetClass =
  | 'forex'
  | 'metals'
  | 'indices'
  | 'crypto'
  | 'stocks'
  | 'commodities';

/**
 * Honest data freshness classification. Never request a LIVE claim unless the
 * provider actually streams live data (e.g. a connected MT5 gateway).
 */
export type DataStatus =
  | 'LIVE'
  | 'DELAYED'
  | 'HISTORICAL'
  | 'CACHED'
  | 'SIMULATED'
  | 'UNAVAILABLE';

export interface Candle {
  /** Bar open time, unix seconds (UTC). */
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface Quote {
  symbol: string;
  bid: number;
  ask: number;
  last: number;
  spread: number;
  /** Absolute change versus previous session close. */
  change: number;
  changePercent: number;
  high: number;
  low: number;
  volume: number;
  /** Provider timestamp, unix ms. */
  time: number;
  status: DataStatus;
  source: string;
}

export interface SymbolMeta {
  symbol: string;
  name: string;
  description: string;
  assetClass: AssetClass;
  exchange: string;
  /** Quote currency of the instrument. */
  currency: string;
  digits: number;
  /** Minimal price increment used for routing / rounding. */
  tickSize: number;
  /** What 1 point of price means in account currency per 1.00 lot. */
  contractSize: number;
  /** Typical broker spread expressed in ticks. */
  spreadTicks: number;
  /** Trading session label shown in the UI. */
  session: string;
  /** Session windows in UTC minutes-from-midnight; empty = 24h continuous. */
  sessionsUtc: Array<{ start: number; end: number }>;
  /** Crypto trades through the weekend. */
  tradesWeekend: boolean;
  /** Provider specific identifiers. */
  providerSymbols: Partial<Record<MarketDataProviderId, string>>;
  /** Reference price used by the simulated feed. */
  basePrice: number;
  /** Daily volatility as a fraction (0.01 = 1%). */
  dailyVolatility: number;
  /** Average traded volume per M1 bar (simulated feed only). */
  baseVolume: number;
}

export type MarketDataProviderId =
  | 'mt5gateway'
  | 'twelvedata'
  | 'finnhub'
  | 'polygon'
  | 'alphavantage'
  | 'yahoo'
  | 'synthetic';

export interface CandleRequest {
  symbol: string;
  timeframe: Timeframe;
  limit: number;
  /** Only closed bars (excludes the currently forming bar). */
  closedOnly?: boolean;
}

export interface CandleResponse {
  symbol: string;
  timeframe: Timeframe;
  candles: Candle[];
  status: DataStatus;
  source: MarketDataProviderId;
  servedAt: number;
  /** Human readable warnings, e.g. fallback notices. */
  warnings: string[];
  /** True when the provider streams updates (enables the live ticker). */
  streamable: boolean;
}

export interface QuoteResponse {
  quote: Quote;
  warnings: string[];
}

export interface SymbolSearchResult {
  symbol: string;
  name: string;
  assetClass: AssetClass;
  exchange: string;
  description: string;
}

/**
 * A point-in-time snapshot handed to the analysis / AI / scanner engines.
 * Built exclusively from provider data — never invented.
 */
export interface MarketSnapshot {
  symbol: SymbolMeta;
  timeframe: Timeframe;
  candles: Candle[];
  quote: Quote;
  status: DataStatus;
  source: MarketDataProviderId;
  generatedAt: number;
  warnings: string[];
}
