import { route, jsonOk } from '@/lib/api/http';
import { requireAdmin } from '@/lib/auth/guard';
import { db } from '@/lib/db/ready';

export const runtime = 'nodejs';

export const GET = route(async () => {
  await requireAdmin();
  const client = await db();
  const payments = await client.all('SELECT * FROM payments ORDER BY created_at DESC LIMIT 100');
  const subscriptions = await client.all('SELECT * FROM subscriptions ORDER BY created_at DESC LIMIT 100');
  const totals = await client.get<{ total: number | null; count: number }>(
    "SELECT SUM(amount) AS total, COUNT(*) AS count FROM payments WHERE status = 'paid'",
  );
  return jsonOk({
    payments,
    subscriptions,
    totals: { amount: Number(totals?.total ?? 0), count: totals?.count ?? 0 },
    providerStatus: {
      midtrans: Boolean(process.env.MIDTRANS_SERVER_KEY),
      xendit: Boolean(process.env.XENDIT_SECRET_KEY),
      stripe: Boolean(process.env.STRIPE_SECRET_KEY),
    },
    note: 'Only verified webhooks can create paid rows. There is no manual "mark as paid" action.',
  });
});
