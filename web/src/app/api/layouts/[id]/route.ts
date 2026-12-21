import { z } from 'zod';
import { route, jsonOk, parseBody, notFound, forbidden } from '@/lib/api/http';
import { requireAuth, enforceCsrf, requireFeature } from '@/lib/auth/guard';
import { db } from '@/lib/db/ready';

export const runtime = 'nodejs';

async function owned(userId: string, id: string) {
  const client = await db();
  const row = await client.get<{ id: string; user_id: string }>('SELECT id, user_id FROM layouts WHERE id = ?', [id]);
  if (!row) throw notFound('Layout not found');
  if (row.user_id !== userId) throw forbidden('Not your layout');
  return row;
}

const schema = z.object({ name: z.string().min(1).max(80).optional(), config: z.record(z.unknown()).optional(), isDefault: z.boolean().optional() });

export const PATCH = route(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  await enforceCsrf(req);
  const { user } = await requireFeature('workspace.persist');
  const { id } = await ctx.params;
  await owned(user.id, id);
  const body = await parseBody(req, schema);
  const client = await db();
  if (body.isDefault) await client.run('UPDATE layouts SET is_default = 0 WHERE user_id = ?', [user.id]);
  await client.run(
    'UPDATE layouts SET name = COALESCE(?, name), config_json = COALESCE(?, config_json), is_default = COALESCE(?, is_default), updated_at = ? WHERE id = ?',
    [body.name ?? null, body.config ? JSON.stringify(body.config) : null, body.isDefault === undefined ? null : body.isDefault ? 1 : 0, Date.now(), id],
  );
  return jsonOk({ updated: true });
});

export const DELETE = route(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  await enforceCsrf(req);
  const { user } = await requireAuth();
  const { id } = await ctx.params;
  await owned(user.id, id);
  const client = await db();
  await client.run('DELETE FROM layouts WHERE id = ?', [id]);
  return jsonOk({ deleted: id });
});
