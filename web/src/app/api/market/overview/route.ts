import { route, jsonOk } from '@/lib/api/http';
import { getQuotes } from '@/lib/market/service';
import { symbolsByClass } from '@/lib/market/catalog';
import { isTradableNow } from '@/lib/market/catalog';

export const runtime = 'nodejs';

const HIGHLIGHTS: Record<string, string[]> = {
  metals: ['XAUUSD', 'XAGUSD', 'XPTUSD'],
  forex: ['EURUSD', 'GBPUSD', 'USDJPY', 'AUDUSD'],
  indices: ['US30', 'NAS100', 'SPX500', 'GER40'],
  crypto: ['BTCUSD', 'ETHUSD', 'SOLUSD'],
  stocks: ['AAPL', 'NVDA', 'TSLA', 'BBCA.JK'],
  commodities: ['USOIL', 'UKOIL', 'NATGAS'],
};

export const GET = route(async () => {
  const groups = symbolsByClass();
  const all = Object.values(HIGHLIGHTS).flat();
  const quotes = await getQuotes(all);
  const bySymbol = new Map(quotes.map((q) => [q.quote.symbol, q.quote]));
  return jsonOk({
    groups: Object.entries(HIGHLIGHTS).map(([assetClass, symbols]) => ({
      assetClass,
      available: groups[assetClass as keyof typeof groups]?.length ?? 0,
      instruments: symbols.map((s) => ({
        symbol: s,
        quote: bySymbol.get(s) ?? null,
        marketOpen: isTradableNow({ ...groups[assetClass as keyof typeof groups].find((m) => m.symbol === s)! }),
      })),
    })),
    notes: [
      'Each instrument shows its own provider status. SIMULATED values are synthetic demo data, not market prices.',
    ],
  });
});
