import { z } from 'zod';
import { route, jsonOk, parseBody } from '@/lib/api/http';
import { requireAdmin } from '@/lib/auth/guard';
import { db } from '@/lib/db/ready';
import { newId } from '@/lib/db/client';

export const runtime = 'nodejs';

export const GET = route(async () => {
  await requireAdmin();
  const client = await db();
  const flags = await client.all('SELECT * FROM feature_flags ORDER BY key');
  const announcements = await client.all('SELECT * FROM announcements ORDER BY created_at DESC LIMIT 20');
  return jsonOk({ flags, announcements });
});

const schema = z.object({
  key: z.string().min(1).max(60),
  value: z.string().max(400),
});

export const PATCH = route(async (req: Request) => {
  const { user } = await requireAdmin();
  const body = await parseBody(req, schema);
  const client = await db();
  await client.run('UPDATE feature_flags SET value = ?, updated_at = ? WHERE key = ?', [body.value, Date.now(), body.key]);
  await client.run('INSERT INTO audit_logs (id, user_id, action, target, ip, meta_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)', [
    newId(), user.id, 'admin.flag_update', body.key, req.headers.get('x-forwarded-for'), JSON.stringify(body), Date.now(),
  ]);
  return jsonOk({ updated: body.key, value: body.value });
});
