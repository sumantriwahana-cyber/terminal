import { route, jsonOk, notFound, forbidden } from '@/lib/api/http';
import { requireAuth, enforceCsrf } from '@/lib/auth/guard';
import { db } from '@/lib/db/ready';
import { revokeSession } from '@/lib/auth/session';

export const runtime = 'nodejs';

export const DELETE = route(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  await enforceCsrf(req);
  const { user } = await requireAuth();
  const { id } = await ctx.params;
  const client = await db();
  const row = await client.get<{ id: string; user_id: string }>('SELECT id, user_id FROM sessions WHERE id = ?', [id]);
  if (!row) throw notFound('Session not found');
  if (row.user_id !== user.id) throw forbidden('Not your session');
  await revokeSession(id);
  return jsonOk({ revoked: id });
});
