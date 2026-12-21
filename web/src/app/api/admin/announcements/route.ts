import { z } from 'zod';
import { route, jsonOk, parseBody } from '@/lib/api/http';
import { requireAdmin } from '@/lib/auth/guard';
import { db } from '@/lib/db/ready';
import { newId } from '@/lib/db/client';

export const runtime = 'nodejs';

const schema = z.object({
  title: z.string().min(3).max(140),
  body: z.string().min(3).max(2000),
  level: z.enum(['info', 'warning', 'critical']).default('info'),
});

export const POST = route(async (req: Request) => {
  await requireAdmin();
  const body = await parseBody(req, schema);
  const client = await db();
  const id = newId();
  await client.run('UPDATE announcements SET active = 0', []);
  await client.run('INSERT INTO announcements (id, title, body, level, active, created_at) VALUES (?, ?, ?, ?, 1, ?)', [
    id, body.title, body.body, body.level, Date.now(),
  ]);
  return jsonOk({ announcement: { id, ...body, active: true } });
});
