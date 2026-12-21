import { z } from 'zod';
import { route, jsonOk, parseBody } from '@/lib/api/http';
import { scannerRuleCatalog, scanSymbol, type ScanRuleId } from '@/lib/scanner/engine';
import { getCandles } from '@/lib/market/service';
import { getSymbol, requireSymbol } from '@/lib/market/catalog';
import { isTimeframe } from '@/lib/market/timeframes';
import { requireFeature } from '@/lib/auth/guard';
import { badRequest } from '@/lib/api/http';
import { limitsOf } from '@/lib/billing/plans';

export const runtime = 'nodejs';

export const GET = route(async () => {
  return jsonOk({
    rules: scannerRuleCatalog(),
    usage: 'POST { symbols: string[], timeframes: string[], rules: string[], minConfidence?: number, maxResults?: number }',
  });
});

const schema = z.object({
  symbols: z.array(z.string()).min(1).max(40),
  timeframes: z.array(z.string()).min(1).max(3),
  rules: z.array(z.string()).min(1),
  minConfidence: z.number().min(0).max(100).optional(),
  maxResults: z.number().min(1).max(200).optional(),
  direction: z.enum(['all', 'bullish', 'bearish']).optional(),
});

export const POST = route(async (req: Request) => {
  const { user, claims } = await requireFeature('scanner.basic');
  const body = await parseBody(req, schema);

  const limits = limitsOf(user.plan);
  const chain = [...new Set(body.symbols.map((s) => s.trim().toUpperCase()).filter((s) => getSymbol(s)))];
  if (!chain.length) throw badRequest('No valid symbols supplied');
  if (chain.length > limits.scannerSymbols) {
    throw badRequest(`Your plan scans at most ${limits.scannerSymbols} symbols per request (requested ${chain.length}).`);
  }
  const timeframes = body.timeframes.filter(isTimeframe);
  if (!timeframes.length) throw badRequest('No valid timeframe supplied');
  void claims;

  const started = Date.now();
  const jobs: Array<{ symbol: string; timeframe: string }> = [];
  for (const symbol of chain) for (const tf of timeframes) jobs.push({ symbol, timeframe: tf });

  const rows: Awaited<ReturnType<typeof scanSymbol>>['row'][] = [];
  const errors: Array<{ symbol: string; timeframe: string; error: string }> = [];

  // Bounded concurrency: keeps provider rate limits and CPU under control.
  const CONCURRENCY = 4;
  let cursor = 0;
  async function worker() {
    while (cursor < jobs.length) {
      const job = jobs[cursor++];
      try {
        const res = await getCandles({ symbol: job.symbol, timeframe: job.timeframe as never, limit: 320 });
        if (res.candles.length < 60) {
          errors.push({ ...job, error: `Only ${res.candles.length} candles available` });
          continue;
        }
        const scanned = scanSymbol({
          symbol: job.symbol,
          timeframe: job.timeframe as never,
          candles: res.candles,
          rules: body.rules as ScanRuleId[],
          dataStatus: res.status,
          dataSource: res.source,
        });
        if (!scanned.matched) continue;
        if (body.minConfidence !== undefined && scanned.row.confidence < body.minConfidence) continue;
        if (body.direction && body.direction !== 'all' && scanned.row.direction !== body.direction) continue;
        rows.push(scanned.row);
      } catch (err) {
        errors.push({ ...job, error: err instanceof Error ? err.message : 'scan failed' });
      }
    }
  }
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));

  rows.sort((a, b) => b.confidence - a.confidence);
  return jsonOk({
    rows: rows.slice(0, body.maxResults ?? 50),
    scanned: jobs.length,
    matched: rows.length,
    durationMs: Date.now() - started,
    errors: errors.slice(0, 10),
    dataStatuses: [...new Set(rows.map((r) => r.dataStatus))],
    disclaimer: 'Scanner output is rule-based signal detection, not a recommendation or performance promise.',
  });
});

