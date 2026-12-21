import type { NextRequest } from 'next/server';
import { z } from 'zod';
import { getDb } from '@/lib/db/client';
import { requireAuth } from '@/lib/auth/guard';
import { route, jsonOk, notFound } from '@/lib/api/http';

export const dynamic = 'force-dynamic';

const patchSchema = z.object({
  setup: z.string().max(120).nullable().optional(),
  notes: z.string().max(4000).nullable().optional(),
  exitPrice: z.number().positive().nullable().optional(),
  pnl: z.number().nullable().optional(),
});

export const PATCH = route(async (request: NextRequest, context: { params: Promise<{ id: string }> }) => {
  const { user } = await requireAuth();
  const { id } = await context.params;
  const body = patchSchema.parse(await request.json());
  const db = await getDb();
  const existing = await db.get<{ id: string; entry_price: number | null; pnl: number | null }>(
    'SELECT id, entry_price, pnl FROM journal_entries WHERE id = ? AND user_id = ?',
    [id, user.id],
  );
  if (!existing) throw notFound('Journal entry not found');

  await db.run(
    `UPDATE journal_entries SET setup = COALESCE(?, setup), notes = COALESCE(?, notes),
       exit_price = COALESCE(?, exit_price), pnl = COALESCE(?, pnl), updated_at = ?
     WHERE id = ? AND user_id = ?`,
    [body.setup ?? null, body.notes ?? null, body.exitPrice ?? null, body.pnl ?? null, Date.now(), id, user.id],
  );
  return jsonOk({ entry: await db.get('SELECT * FROM journal_entries WHERE id = ?', [id]) });
});

export const DELETE = route(async (request: NextRequest, context: { params: Promise<{ id: string }> }) => {
  const { user } = await requireAuth();
  const { id } = await context.params;
  const db = await getDb();
  const result = await db.run('DELETE FROM journal_entries WHERE id = ? AND user_id = ?', [id, user.id]);
  if (!result.changes) throw notFound('Journal entry not found');
  return jsonOk({ deleted: true });
});
