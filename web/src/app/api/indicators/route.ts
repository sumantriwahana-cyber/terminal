import { route, jsonOk } from '@/lib/api/http';
import { INDICATOR_COUNT, indicatorCatalog, mt5Parity } from '@/lib/indicators/registry';

export const runtime = 'nodejs';

export const GET = route(async () => {
  const catalog = indicatorCatalog();
  return jsonOk({
    count: INDICATOR_COUNT,
    indicators: catalog,
    categories: [...new Set(catalog.map((c) => c.category))],
    mt5Parity: mt5Parity(),
    note: 'Computation runs identically on the server (scanner/signals/backtests) and in the browser (chart rendering).',
  });
});
