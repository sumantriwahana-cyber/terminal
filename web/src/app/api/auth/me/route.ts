import { route, jsonOk } from '@/lib/api/http';
import { getAccessClaims, getUserById } from '@/lib/auth/session';
import { limitsOf, planOf } from '@/lib/billing/plans';
import { db } from '@/lib/db/ready';

export const runtime = 'nodejs';

export const GET = route(async () => {
  const claims = await getAccessClaims();
  if (!claims) return jsonOk({ authenticated: false, user: null });
  const user = await getUserById(claims.sub);
  if (!user) return jsonOk({ authenticated: false, user: null });
  const client = await db();
  const flags = await client.all<{ key: string; value: string }>('SELECT key, value FROM feature_flags');
  const announcement = await client.get<{ title: string; body: string; level: string }>(
    'SELECT title, body, level FROM announcements WHERE active = 1 ORDER BY created_at DESC LIMIT 1',
  );
  return jsonOk({
    authenticated: true,
    user,
    plan: planOf(user.plan),
    limits: limitsOf(user.plan),
    featureFlags: Object.fromEntries(flags.map((f) => [f.key, f.value])),
    announcement: announcement ?? null,
  });
});
