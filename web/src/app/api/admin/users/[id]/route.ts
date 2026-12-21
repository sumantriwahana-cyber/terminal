import { z } from 'zod';
import { route, jsonOk, parseBody, notFound } from '@/lib/api/http';
import { requireRole } from '@/lib/auth/guard';
import { db } from '@/lib/db/ready';
import { newId } from '@/lib/db/client';

export const runtime = 'nodejs';

const schema = z.object({
  plan: z.enum(['free', 'basic', 'pro', 'premium', 'admin']).optional(),
  role: z.enum(['member', 'premium_member', 'support', 'admin', 'super_admin']).optional(),
  banned: z.boolean().optional(),
  banReason: z.string().max(300).optional(),
});

export const PATCH = route(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { user: actor } = await requireRole(['admin', 'super_admin']);
  const { id } = await ctx.params;
  const patch = await parseBody(req, schema);
  const client = await db();
  const target = await client.get<{ id: string; role: string }>('SELECT id, role FROM users WHERE id = ?', [id]);
  if (!target) throw notFound('User not found');
  // Only a super admin may touch another admin/super admin.
  if (['admin', 'super_admin'].includes(target.role) && actor.role !== 'super_admin') {
    throw notFound('User not found');
  }
  const nowMs = Date.now();
  await client.run(
    'UPDATE users SET plan = COALESCE(?, plan), role = COALESCE(?, role), banned = COALESCE(?, banned), ban_reason = COALESCE(?, ban_reason), updated_at = ? WHERE id = ?',
    [patch.plan ?? null, patch.role ?? null, patch.banned === undefined ? null : patch.banned ? 1 : 0, patch.banReason ?? null, nowMs, id],
  );
  if (patch.banned === true) {
    await client.run('UPDATE sessions SET revoked_at = ? WHERE user_id = ?', [nowMs, id]);
  }
  await client.run('INSERT INTO audit_logs (id, user_id, action, target, ip, meta_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)', [
    newId(), actor.id, 'admin.user_update', id, req.headers.get('x-forwarded-for'), JSON.stringify(patch), nowMs,
  ]);
  const updated = await client.get('SELECT id, email, name, role, plan, banned FROM users WHERE id = ?', [id]);
  return jsonOk({ user: updated });
});
