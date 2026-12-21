import { z } from 'zod';
import { route, jsonOk, parseBody, notFound, forbidden } from '@/lib/api/http';
import { requireAuth, enforceCsrf } from '@/lib/auth/guard';
import { db } from '@/lib/db/ready';

export const runtime = 'nodejs';

async function owned(userId: string, id: string) {
  const client = await db();
  const row = await client.get<{ id: string; user_id: string }>('SELECT id, user_id FROM drawings WHERE id = ?', [id]);
  if (!row) throw notFound('Drawing not found');
  if (row.user_id !== userId) throw forbidden('Not your drawing');
  return row;
}

const schema = z.object({ payload: z.record(z.unknown()).optional(), locked: z.boolean().optional() });

export const PATCH = route(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  await enforceCsrf(req);
  const { user } = await requireAuth();
  const { id } = await ctx.params;
  await owned(user.id, id);
  const body = await parseBody(req, schema);
  const client = await db();
  await client.run('UPDATE drawings SET payload_json = COALESCE(?, payload_json), locked = COALESCE(?, locked), updated_at = ? WHERE id = ?', [
    body.payload ? JSON.stringify(body.payload) : null,
    body.locked === undefined ? null : body.locked ? 1 : 0,
    Date.now(),
    id,
  ]);
  return jsonOk({ updated: true });
});

export const DELETE = route(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  await enforceCsrf(req);
  const { user } = await requireAuth();
  const { id } = await ctx.params;
  await owned(user.id, id);
  const client = await db();
  await client.run('DELETE FROM drawings WHERE id = ?', [id]);
  return jsonOk({ deleted: id });
});
