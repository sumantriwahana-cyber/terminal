import { z } from 'zod';
import { route, jsonOk, parseBody, badRequest } from '@/lib/api/http';
import { requireAuth, enforceCsrf, requireFeature } from '@/lib/auth/guard';
import { db } from '@/lib/db/ready';
import { newId } from '@/lib/db/client';
import { limitsOf } from '@/lib/billing/plans';

export const runtime = 'nodejs';

export const GET = route(async () => {
  const { user } = await requireAuth();
  const client = await db();
  const rows = await client.all<{ id: string; name: string; config_json: string; is_default: number; updated_at: number }>(
    'SELECT id, name, config_json, is_default, updated_at FROM layouts WHERE user_id = ? ORDER BY updated_at DESC',
    [user.id],
  );
  return jsonOk({
    layouts: rows.map((r) => ({ id: r.id, name: r.name, config: JSON.parse(r.config_json), isDefault: Boolean(r.is_default), updatedAt: Number(r.updated_at) })),
    limits: { slots: limitsOf(user.plan).layoutSlots, maxCharts: limitsOf(user.plan).maxCharts },
  });
});

const schema = z.object({
  name: z.string().min(1).max(80),
  config: z.record(z.unknown()),
  isDefault: z.boolean().optional(),
});

export const POST = route(async (req: Request) => {
  await enforceCsrf(req);
  const { user } = await requireFeature('workspace.persist');
  const body = await parseBody(req, schema);
  const client = await db();
  const count = await client.get<{ c: number }>('SELECT COUNT(*) AS c FROM layouts WHERE user_id = ?', [user.id]);
  const slots = limitsOf(user.plan).layoutSlots;
  if ((count?.c ?? 0) >= slots) throw badRequest(`Your plan stores ${slots} saved layouts.`);

  const id = newId();
  const nowMs = Date.now();
  if (body.isDefault) await client.run('UPDATE layouts SET is_default = 0 WHERE user_id = ?', [user.id]);
  await client.run(
    'INSERT INTO layouts (id, user_id, name, config_json, is_default, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    [id, user.id, body.name, JSON.stringify(body.config), body.isDefault ? 1 : 0, nowMs, nowMs],
  );
  return jsonOk({ layout: { id, name: body.name, config: body.config, isDefault: Boolean(body.isDefault) } });
});
