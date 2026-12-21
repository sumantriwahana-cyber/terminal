import { z } from 'zod';
import { route, jsonOk, parseQuery } from '@/lib/api/http';
import { requireAdmin } from '@/lib/auth/guard';
import { db } from '@/lib/db/ready';

export const runtime = 'nodejs';

const schema = z.object({
  q: z.string().max(120).optional(),
  plan: z.string().max(20).optional(),
  limit: z.string().optional(),
  offset: z.string().optional(),
});

export const GET = route(async (req: Request) => {
  await requireAdmin();
  const q = parseQuery(req, schema);
  const client = await db();
  const limit = Math.min(200, Number(q.limit ?? 50) || 50);
  const offset = Math.max(0, Number(q.offset ?? 0) || 0);
  const filters: string[] = [];
  const params: unknown[] = [];
  if (q.q) {
    filters.push('(email LIKE ? OR name LIKE ?)');
    params.push(`%${q.q}%`, `%${q.q}%`);
  }
  if (q.plan) {
    filters.push('plan = ?');
    params.push(q.plan);
  }
  const where = filters.length ? `WHERE ${filters.join(' AND ')}` : '';
  const rows = await client.all(
    `SELECT id, email, name, role, plan, email_verified, banned, created_at, last_login_at, trial_ends_at
     FROM users ${where} ORDER BY created_at DESC LIMIT ? OFFSET ?`,
    [...params, limit, offset],
  );
  const total = await client.get<{ c: number }>(`SELECT COUNT(*) AS c FROM users ${where}`, params);
  return jsonOk({ users: rows, total: total?.c ?? 0, limit, offset });
});
