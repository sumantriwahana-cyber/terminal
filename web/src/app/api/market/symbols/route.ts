import { z } from 'zod';
import { route, jsonOk, parseQuery } from '@/lib/api/http';
import { SYMBOLS, searchSymbols, symbolsByClass } from '@/lib/market/catalog';

export const runtime = 'nodejs';

const schema = z.object({
  q: z.string().max(80).optional(),
  assetClass: z.enum(['forex', 'metals', 'indices', 'crypto', 'stocks', 'commodities']).optional(),
  grouped: z.string().optional(),
});

export const GET = route(async (req: Request) => {
  const { q, assetClass, grouped } = parseQuery(req, schema);
  if (grouped === '1') {
    const classes = symbolsByClass();
    return jsonOk({
      groups: Object.entries(classes).map(([assetClassKey, symbols]) => ({
        assetClass: assetClassKey,
        symbols: symbols.map((s) => ({
          symbol: s.symbol, name: s.name, exchange: s.exchange, digits: s.digits, session: s.session,
        })),
      })),
      total: SYMBOLS.length,
    });
  }
  return jsonOk({ results: searchSymbols(q ?? '', assetClass), total: SYMBOLS.length });
});
