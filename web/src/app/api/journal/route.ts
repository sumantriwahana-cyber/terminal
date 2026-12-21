import type { NextRequest } from 'next/server';
import { z } from 'zod';
import { getDb } from '@/lib/db/client';
import { newId, now } from '@/lib/db/ready';
import { requireAuth } from '@/lib/auth/guard';
import { route, jsonOk } from '@/lib/api/http';

export const dynamic = 'force-dynamic';

interface JournalRow {
  id: string;
  user_id: string;
  symbol: string;
  direction: string;
  entry_price: number | null;
  exit_price: number | null;
  volume: number | null;
  pnl: number | null;
  setup: string | null;
  notes: string | null;
  tags_json: string | null;
  created_at: number;
  updated_at: number;
}

/** R multiple is derived, never stored twice: pnl / risk captured with the entry. */
function toEntry(row: JournalRow) {
  let tags: string[] = [];
  let riskAmount: number | null = null;
  if (row.tags_json) {
    try {
      const parsed = JSON.parse(row.tags_json) as { tags?: string[]; riskAmount?: number };
      tags = Array.isArray(parsed.tags) ? parsed.tags : [];
      riskAmount = typeof parsed.riskAmount === 'number' ? parsed.riskAmount : null;
    } catch {
      tags = [];
    }
  }
  return {
    ...row,
    tags,
    r_multiple:
      row.pnl !== null && riskAmount !== null && riskAmount > 0
        ? Math.round((Number(row.pnl) / riskAmount) * 100) / 100
        : null,
  };
}

const createSchema = z.object({
  symbol: z.string().min(2).max(24).transform((value) => value.toUpperCase()),
  direction: z.enum(['long', 'short']),
  setup: z.string().max(120).nullable().optional(),
  notes: z.string().max(4000).nullable().optional(),
  tags: z.array(z.string().max(32)).max(12).optional(),
  entryPrice: z.number().positive().nullable().optional(),
  exitPrice: z.number().positive().nullable().optional(),
  pnl: z.number().nullable().optional(),
  riskAmount: z.number().positive().nullable().optional(),
  volume: z.number().positive().nullable().optional(),
  tradedAt: z.number().int().positive().optional(),
});

export const GET = route(async (request: NextRequest) => {
  const { user } = await requireAuth();
  const url = new URL(request.url);
  const limit = Math.min(200, Math.max(1, Number(url.searchParams.get('limit') ?? 50)));
  const symbol = url.searchParams.get('symbol');
  const db = await getDb();
  const rows = symbol
    ? await db.all<JournalRow>(
        `SELECT * FROM journal_entries WHERE user_id = ? AND symbol = ? ORDER BY created_at DESC LIMIT ?`,
        [user.id, symbol.toUpperCase(), limit],
      )
    : await db.all<JournalRow>(
        `SELECT * FROM journal_entries WHERE user_id = ? ORDER BY created_at DESC LIMIT ?`,
        [user.id, limit],
      );

  const aggregate = await db.get<{ total: number | null; wins: number | null; net: number | null }>(
    `SELECT COUNT(*) AS total,
            SUM(CASE WHEN pnl > 0 THEN 1 ELSE 0 END) AS wins,
            SUM(COALESCE(pnl, 0)) AS net
       FROM journal_entries WHERE user_id = ?`,
    [user.id],
  );

  return jsonOk({
    entries: rows.map(toEntry),
    summary: {
      total: Number(aggregate?.total ?? 0),
      wins: Number(aggregate?.wins ?? 0),
      netPnl: Number(aggregate?.net ?? 0),
      winRate: aggregate?.total ? Math.round((Number(aggregate.wins ?? 0) / Number(aggregate.total)) * 1000) / 10 : null,
    },
  });
});

export const POST = route(async (request: NextRequest) => {
  const { user } = await requireAuth();
  const body = createSchema.parse(await request.json());
  const db = await getDb();
  const id = newId();
  const stamp = now();
  const meta = JSON.stringify({ tags: body.tags ?? [], riskAmount: body.riskAmount ?? null });
  await db.run(
    `INSERT INTO journal_entries (id, user_id, symbol, direction, entry_price, exit_price, volume, pnl, setup, notes, tags_json, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      user.id,
      body.symbol,
      body.direction,
      body.entryPrice ?? null,
      body.exitPrice ?? null,
      body.volume ?? null,
      body.pnl ?? null,
      body.setup ?? null,
      body.notes ?? null,
      meta,
      body.tradedAt ?? stamp,
      stamp,
    ],
  );
  const entry = await db.get<JournalRow>('SELECT * FROM journal_entries WHERE id = ?', [id]);
  return jsonOk({ entry: entry ? toEntry(entry) : null }, { status: 201 });
});
