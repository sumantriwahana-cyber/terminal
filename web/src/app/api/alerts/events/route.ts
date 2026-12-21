import { route, jsonOk } from '@/lib/api/http';
import { requireAuth } from '@/lib/auth/guard';
import { db } from '@/lib/db/ready';
import { syncAlerts } from '@/lib/alerts/engine';

export const runtime = 'nodejs';

/** Evaluates active alerts and returns recent trigger events. */
export const GET = route(async () => {
  const { user } = await requireAuth();
  const sync = await syncAlerts(user.id);
  const client = await db();
  const events = await client.all(
    'SELECT * FROM alert_events WHERE user_id = ? ORDER BY triggered_at DESC LIMIT 50',
    [user.id],
  );
  const notifications = await client.all(
    'SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 30',
    [user.id],
  );
  return jsonOk({ sync, events, notifications: notifications.filter((n) => (n as { read_at: number | null }).read_at === null) });
});
