import { z } from 'zod';
import { route, jsonOk, parseBody, notFound, forbidden } from '@/lib/api/http';
import { requireAuth, enforceCsrf } from '@/lib/auth/guard';
import { db } from '@/lib/db/ready';
import type { AlertRow } from '@/lib/alerts/engine';

export const runtime = 'nodejs';

async function ownedAlert(userId: string, id: string): Promise<AlertRow> {
  const client = await db();
  const row = await client.get<AlertRow>('SELECT * FROM alerts WHERE id = ?', [id]);
  if (!row) throw notFound('Alert not found');
  if (row.user_id !== userId) throw forbidden('Not your alert');
  return row;
}

const schema = z.object({
  status: z.enum(['active', 'paused']).optional(),
  label: z.string().max(120).optional(),
  frequency: z.enum(['once', 'once_per_bar', 'once_per_close', 'repeated']).optional(),
});

export const PATCH = route(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  await enforceCsrf(req);
  const { user } = await requireAuth();
  const { id } = await ctx.params;
  await ownedAlert(user.id, id);
  const patch = await parseBody(req, schema);
  const client = await db();
  await client.run(
    'UPDATE alerts SET status = COALESCE(?, status), label = COALESCE(?, label), frequency = COALESCE(?, frequency) WHERE id = ?',
    [patch.status ?? null, patch.label ?? null, patch.frequency ?? null, id],
  );
  const updated = await client.get<AlertRow>('SELECT * FROM alerts WHERE id = ?', [id]);
  return jsonOk({ alert: updated });
});

export const DELETE = route(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  await enforceCsrf(req);
  const { user } = await requireAuth();
  const { id } = await ctx.params;
  await ownedAlert(user.id, id);
  const client = await db();
  await client.run('DELETE FROM alerts WHERE id = ?', [id]);
  return jsonOk({ deleted: id });
});
