import { route, jsonOk } from '@/lib/api/http';
import { requireAdmin } from '@/lib/auth/guard';
import { db } from '@/lib/db/ready';

export const runtime = 'nodejs';

export const GET = route(async () => {
  await requireAdmin();
  const client = await db();
  const logs = await client.all('SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT 200');
  return jsonOk({ logs });
});
