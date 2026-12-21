import type { AssetClass, SymbolMeta, SymbolSearchResult } from '@/types/market';

/**
 * Instrument catalogue.
 *
 * Values here are *specification* data (digits, tick size, session, provider
 * identifiers) — never prices. The simulated feed derives prices from
 * `basePrice`, and real providers always override it with live/delayed data.
 */

const SESSION_24_5 = '24/5 (Sun 22:00 – Fri 21:00 UTC)';
const SESSION_CRYPTO = '24/7';
const SESSION_US_EQUITY = 'Mon–Fri 14:30–21:00 UTC';
const SESSION_US_INDEX = 'Mon–Fri 13:30–20:00 UTC';
const SESSION_EU = 'Mon–Fri 07:00–15:30 UTC';
const SESSION_ASIA = 'Mon–Fri 00:00–06:00 UTC';
const SESSION_COMMODITY = 'Mon–Fri 13:00–19:30 UTC';

type CatalogInput = Omit<SymbolMeta, 'providerSymbols' | 'sessionsUtc' | 'tradesWeekend' | 'contractSize'> &
  Partial<Pick<SymbolMeta, 'providerSymbols' | 'sessionsUtc' | 'tradesWeekend' | 'contractSize'>>;

function fx(
  symbol: string,
  name: string,
  basePrice: number,
  opts: Partial<CatalogInput> & { quote?: string } = {},
): CatalogInput {
  const quote = opts.quote ?? symbol.slice(3).toUpperCase();
  const isJpy = quote === 'JPY';
  const isIdr = quote === 'IDR';
  const digits = isJpy ? 3 : isIdr ? 2 : 5;
  const tickSize = digits === 3 ? 0.001 : digits === 2 ? 0.01 : 0.00001;
  return {
    symbol,
    name,
    description: `${name} spot FX pair`,
    assetClass: 'forex',
    exchange: 'OTC FX',
    currency: quote,
    digits,
    tickSize,
    spreadTicks: opts.spreadTicks ?? 12,
    session: SESSION_24_5,
    basePrice,
    dailyVolatility: opts.dailyVolatility ?? (isIdr ? 0.006 : 0.0055),
    baseVolume: opts.baseVolume ?? 950,
    ...opts,
  };
}

function equity(
  symbol: string,
  name: string,
  basePrice: number,
  exchange: string,
  dailyVolatility = 0.02,
  providerSymbols: SymbolMeta['providerSymbols'] = {},
): CatalogInput {
  return {
    symbol,
    name,
    description: `${name} common stock`,
    assetClass: 'stocks',
    exchange,
    currency: 'USD',
    digits: 2,
    tickSize: 0.01,
    contractSize: 1,
    spreadTicks: 2,
    session: SESSION_US_EQUITY,
    basePrice,
    dailyVolatility,
    baseVolume: 4200,
    sessionsUtc: [{ start: 14 * 60 + 30, end: 21 * 60 }],
    providerSymbols: { yahoo: symbol, polygon: symbol, finnhub: symbol, twelvedata: symbol, ...providerSymbols },
  };
}

function crypto(symbol: string, name: string, basePrice: number, providerSymbols: SymbolMeta['providerSymbols'] = {}): CatalogInput {
  return {
    symbol,
    name,
    description: `${name} spot`,
    assetClass: 'crypto',
    exchange: 'Crypto',
    currency: 'USD',
    digits: basePrice >= 100 ? 2 : basePrice >= 1 ? 3 : 5,
    tickSize: basePrice >= 100 ? 0.01 : basePrice >= 1 ? 0.001 : 0.00001,
    contractSize: 1,
    spreadTicks: 8,
    session: SESSION_CRYPTO,
    basePrice,
    dailyVolatility: 0.032,
    baseVolume: 1600,
    tradesWeekend: true,
    providerSymbols: { yahoo: symbol, finnhub: symbol, polygon: symbol, twelvedata: symbol, ...providerSymbols },
  };
}

function index(symbol: string, name: string, basePrice: number, opts: Partial<CatalogInput> = {}): CatalogInput {
  return {
    symbol,
    name,
    description: `${name} cash index CFD`,
    assetClass: 'indices',
    exchange: opts.exchange ?? 'Index CFD',
    currency: 'USD',
    digits: 2,
    tickSize: 0.1,
    contractSize: 1,
    spreadTicks: 6,
    session: SESSION_US_INDEX,
    basePrice,
    dailyVolatility: 0.011,
    baseVolume: 3200,
    ...opts,
  };
}

function commodity(symbol: string, name: string, basePrice: number, opts: Partial<CatalogInput> = {}): CatalogInput {
  return {
    symbol,
    name,
    description: `${name} futures CFD`,
    assetClass: 'commodities',
    exchange: 'Commodity CFD',
    currency: 'USD',
    digits: 2,
    tickSize: 0.01,
    contractSize: 1,
    spreadTicks: 5,
    session: SESSION_COMMODITY,
    basePrice,
    dailyVolatility: 0.022,
    baseVolume: 2400,
    sessionsUtc: [{ start: 13 * 60, end: 19 * 60 + 30 }],
    ...opts,
  };
}

const LIST: CatalogInput[] = [
  // ── Metals ────────────────────────────────────────────────────────────────
  {
    symbol: 'XAUUSD',
    name: 'Gold / US Dollar',
    description: 'Spot gold vs US dollar (CFD reference — not GC futures)',
    assetClass: 'metals',
    exchange: 'OTC Metals',
    currency: 'USD',
    digits: 2,
    tickSize: 0.01,
    contractSize: 100,
    spreadTicks: 25,
    session: SESSION_24_5,
    basePrice: 2648.4,
    dailyVolatility: 0.0098,
    baseVolume: 1800,
    providerSymbols: { yahoo: 'GC=F', twelvedata: 'XAU/USD', mt5gateway: 'XAUUSD', finnhub: 'OANDA:XAU_USD' },
  },
  {
    symbol: 'XAGUSD',
    name: 'Silver / US Dollar',
    description: 'Spot silver vs US dollar',
    assetClass: 'metals',
    exchange: 'OTC Metals',
    currency: 'USD',
    digits: 3,
    tickSize: 0.001,
    contractSize: 5000,
    spreadTicks: 30,
    session: SESSION_24_5,
    basePrice: 31.24,
    dailyVolatility: 0.016,
    baseVolume: 1400,
    providerSymbols: { yahoo: 'SI=F', twelvedata: 'XAG/USD', mt5gateway: 'XAGUSD' },
  },
  {
    symbol: 'XPTUSD',
    name: 'Platinum / US Dollar',
    description: 'Spot platinum vs US dollar',
    assetClass: 'metals',
    exchange: 'OTC Metals',
    currency: 'USD',
    digits: 2,
    tickSize: 0.01,
    contractSize: 100,
    spreadTicks: 60,
    session: SESSION_24_5,
    basePrice: 962.5,
    dailyVolatility: 0.015,
    baseVolume: 320,
    providerSymbols: { yahoo: 'PL=F', mt5gateway: 'XPTUSD' },
  },
  {
    symbol: 'XAUEUR',
    name: 'Gold / Euro',
    description: 'Spot gold vs euro',
    assetClass: 'metals',
    exchange: 'OTC Metals',
    currency: 'EUR',
    digits: 2,
    tickSize: 0.01,
    contractSize: 100,
    spreadTicks: 40,
    session: SESSION_24_5,
    basePrice: 2438.7,
    dailyVolatility: 0.0095,
    baseVolume: 240,
    providerSymbols: { twelvedata: 'XAU/EUR', mt5gateway: 'XAUEUR' },
  },

  // ── FX majors ─────────────────────────────────────────────────────────────
  fx('EURUSD', 'Euro / US Dollar', 1.0842),
  fx('GBPUSD', 'British Pound / US Dollar', 1.2681),
  fx('USDJPY', 'US Dollar / Japanese Yen', 154.32, { spreadTicks: 10 }),
  fx('USDCHF', 'US Dollar / Swiss Franc', 0.8834),
  fx('USDCAD', 'US Dollar / Canadian Dollar', 1.3721),
  fx('AUDUSD', 'Australian Dollar / US Dollar', 0.6521),
  fx('NZDUSD', 'New Zealand Dollar / US Dollar', 0.5912),

  // ── FX minors ─────────────────────────────────────────────────────────────
  fx('EURGBP', 'Euro / British Pound', 0.8551),
  fx('EURJPY', 'Euro / Japanese Yen', 167.32, { spreadTicks: 14 }),
  fx('GBPJPY', 'British Pound / Japanese Yen', 195.72, { spreadTicks: 20 }),
  fx('AUDJPY', 'Australian Dollar / Japanese Yen', 100.62, { spreadTicks: 16 }),
  fx('EURAUD', 'Euro / Australian Dollar', 1.6622),
  fx('GBPAUD', 'British Pound / Australian Dollar', 1.9447),
  fx('NZDCAD', 'New Zealand Dollar / Canadian Dollar', 0.8114),
  fx('CADJPY', 'Canadian Dollar / Japanese Yen', 112.45, { spreadTicks: 18 }),
  fx('CHFJPY', 'Swiss Franc / Japanese Yen', 174.68, { spreadTicks: 18 }),

  // ── FX exotics ────────────────────────────────────────────────────────────
  fx('USDMXN', 'US Dollar / Mexican Peso', 20.142, { spreadTicks: 45 }),
  fx('USDZAR', 'US Dollar / South African Rand', 18.211, { spreadTicks: 60 }),
  fx('USDTRY', 'US Dollar / Turkish Lira', 34.512, { spreadTicks: 90, dailyVolatility: 0.011 }),
  fx('USDIDR', 'US Dollar / Indonesian Rupiah', 15982, { spreadTicks: 120, dailyVolatility: 0.004 }),
  fx('USDSGD', 'US Dollar / Singapore Dollar', 1.3412, { spreadTicks: 20 }),

  // ── Indices ───────────────────────────────────────────────────────────────
  index('US30', 'Dow Jones 30', 43412.5, { providerSymbols: { yahoo: '^DJI', twelvedata: 'DJI', mt5gateway: 'US30' } }),
  index('NAS100', 'Nasdaq 100', 20814.4, {
    providerSymbols: { yahoo: '^NDX', twelvedata: 'NDX', mt5gateway: 'NAS100' },
    dailyVolatility: 0.014,
  }),
  index('SPX500', 'S&P 500', 5931.2, { providerSymbols: { yahoo: '^GSPC', twelvedata: 'SPX', mt5gateway: 'SPX500' } }),
  index('GER40', 'DAX 40', 19943.4, {
    exchange: 'Xetra / Eurex',
    currency: 'EUR',
    session: SESSION_EU,
    sessionsUtc: [{ start: 7 * 60, end: 15 * 60 + 30 }],
    providerSymbols: { yahoo: '^GDAXI', twelvedata: 'DAX', mt5gateway: 'GER40' },
  }),
  index('UK100', 'FTSE 100', 8251.0, {
    exchange: 'London Stock Exchange',
    currency: 'GBP',
    session: SESSION_EU,
    sessionsUtc: [{ start: 7 * 60, end: 15 * 60 + 30 }],
    providerSymbols: { yahoo: '^FTSE', mt5gateway: 'UK100' },
  }),
  index('JP225', 'Nikkei 225', 39442.1, {
    exchange: 'Tokyo Stock Exchange',
    currency: 'JPY',
    session: SESSION_ASIA,
    sessionsUtc: [{ start: 0, end: 6 * 60 }],
    providerSymbols: { yahoo: '^N225', mt5gateway: 'JP225' },
  }),
  index('HK50', 'Hang Seng 50', 19821.4, {
    exchange: 'HKEX',
    currency: 'HKD',
    session: SESSION_ASIA,
    sessionsUtc: [{ start: 1 * 60 + 30, end: 8 * 60 }],
    providerSymbols: { yahoo: '^HSI', mt5gateway: 'HK50' },
  }),
  index('AUS200', 'ASX 200', 8341.2, {
    exchange: 'ASX',
    currency: 'AUD',
    session: 'Mon–Fri 00:00–06:00 UTC',
    sessionsUtc: [{ start: 0, end: 6 * 60 }],
    providerSymbols: { yahoo: '^AXJO', mt5gateway: 'AUS200' },
  }),
  index('IDX30', 'IDX 30 (Jakarta)', 7421.5, {
    exchange: 'Indonesia Stock Exchange',
    currency: 'IDR',
    digits: 2,
    tickSize: 0.5,
    session: 'Mon–Fri 02:00–09:00 UTC',
    sessionsUtc: [{ start: 2 * 60, end: 9 * 60 }],
    providerSymbols: { yahoo: '^JKSE' },
  }),

  // ── Crypto ────────────────────────────────────────────────────────────────
  crypto('BTCUSD', 'Bitcoin', 96540),
  crypto('ETHUSD', 'Ethereum', 3382.4),
  crypto('SOLUSD', 'Solana', 214.6),
  crypto('XRPUSD', 'XRP', 2.312),
  crypto('BNBUSD', 'BNB', 704.2),
  crypto('ADAUSD', 'Cardano', 0.9312),
  crypto('DOGEUSD', 'Dogecoin', 0.3842),

  // ── Stocks ────────────────────────────────────────────────────────────────
  equity('AAPL', 'Apple Inc.', 254.21, 'NASDAQ', 0.017),
  equity('MSFT', 'Microsoft Corp.', 437.62, 'NASDAQ', 0.016),
  equity('NVDA', 'NVIDIA Corp.', 138.42, 'NASDAQ', 0.031),
  equity('TSLA', 'Tesla Inc.', 421.18, 'NASDAQ', 0.038),
  equity('AMZN', 'Amazon.com Inc.', 224.73, 'NASDAQ', 0.021),
  equity('GOOGL', 'Alphabet Inc. Class A', 192.41, 'NASDAQ', 0.019),
  equity('META', 'Meta Platforms Inc.', 604.33, 'NASDAQ', 0.023),
  equity('BBCA.JK', 'Bank Central Asia', 10450, 'IDX', 0.014, { yahoo: 'BBCA.JK' }),
  equity('TLKM.JK', 'Telkom Indonesia', 2870, 'IDX', 0.018, { yahoo: 'TLKM.JK' }),
  equity('ASII.JK', 'Astra International', 4720, 'IDX', 0.017, { yahoo: 'ASII.JK' }),

  // ── Commodities ───────────────────────────────────────────────────────────
  commodity('USOIL', 'WTI Crude Oil', 69.42, { providerSymbols: { yahoo: 'CL=F', twelvedata: 'WTI/USD', mt5gateway: 'USOIL' } }),
  commodity('UKOIL', 'Brent Crude Oil', 73.18, { providerSymbols: { yahoo: 'BZ=F', mt5gateway: 'UKOIL' } }),
  commodity('NATGAS', 'Natural Gas', 3.284, { digits: 3, tickSize: 0.001, providerSymbols: { yahoo: 'NG=F', mt5gateway: 'NATGAS' } }),
  commodity('COPPER', 'Copper', 4.148, { digits: 4, tickSize: 0.0005, providerSymbols: { yahoo: 'HG=F', mt5gateway: 'COPPER' } }),
  commodity('WHEAT', 'Wheat', 542.6, { providerSymbols: { yahoo: 'ZW=F' } }),
  commodity('COFFEE', 'Coffee (Arabica)', 318.4, { providerSymbols: { yahoo: 'KC=F' } }),
];

function withDefaults(input: CatalogInput): SymbolMeta {
  return {
    contractSize: 100000,
    sessionsUtc: [{ start: 0, end: 24 * 60 }],
    tradesWeekend: false,
    providerSymbols: {},
    ...input,
  };
}

export const SYMBOLS: SymbolMeta[] = LIST.map(withDefaults);
export const DEFAULT_SYMBOL = 'XAUUSD';

const BY_SYMBOL = new Map(SYMBOLS.map((s) => [s.symbol.toUpperCase(), s]));

export function getSymbol(symbol: string): SymbolMeta | undefined {
  return BY_SYMBOL.get(symbol.toUpperCase());
}

export function requireSymbol(symbol: string): SymbolMeta {
  const meta = getSymbol(symbol);
  if (!meta) throw new Error(`Unknown symbol: ${symbol}`);
  return meta;
}

export function symbolsByClass(): Record<AssetClass, SymbolMeta[]> {
  const groups: Record<AssetClass, SymbolMeta[]> = {
    forex: [], metals: [], indices: [], crypto: [], stocks: [], commodities: [],
  };
  for (const s of SYMBOLS) groups[s.assetClass].push(s);
  return groups;
}

export function searchSymbols(query: string, assetClass?: AssetClass, limit = 50): SymbolSearchResult[] {
  const q = query.trim().toUpperCase();
  const scored: Array<{ score: number; item: SymbolSearchResult }> = [];
  for (const s of SYMBOLS) {
    if (assetClass && s.assetClass !== assetClass) continue;
    const haystacks = [s.symbol, s.name, s.exchange, s.assetClass];
    let score = 0;
    if (!q) score = 1;
    else {
      if (s.symbol.toUpperCase() === q) score = 100;
      else if (s.symbol.toUpperCase().startsWith(q)) score = 80;
      else if (haystacks.some((h) => h.toUpperCase().includes(q))) score = 50;
      else if (s.description.toUpperCase().includes(q)) score = 20;
    }
    if (score > 0) {
      scored.push({
        score,
        item: {
          symbol: s.symbol,
          name: s.name,
          assetClass: s.assetClass,
          exchange: s.exchange,
          description: s.description,
        },
      });
    }
  }
  return scored.sort((a, b) => b.score - a.score || a.item.symbol.localeCompare(b.item.symbol)).slice(0, limit).map((s) => s.item);
}

export function isTradableNow(meta: SymbolMeta, nowMs = Date.now()): boolean {
  const d = new Date(nowMs);
  const dow = d.getUTCDay();
  if (dow === 0 || dow === 6) {
    if (!meta.tradesWeekend) return false;
  }
  const minutes = d.getUTCHours() * 60 + d.getUTCMinutes();
  if (meta.tradesWeekend) return true;
  return meta.sessionsUtc.some((w) => minutes >= w.start && minutes < w.end);
}
