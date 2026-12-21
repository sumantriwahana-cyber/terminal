import { route, jsonOk } from '@/lib/api/http';
import { requireAuth, enforceCsrf } from '@/lib/auth/guard';
import { listSessions, revokeAllSessions } from '@/lib/auth/session';

export const runtime = 'nodejs';

export const GET = route(async () => {
  const { user, claims } = await requireAuth();
  const sessions = await listSessions(user.id);
  return jsonOk({ sessions, currentSessionId: claims.sid });
});

export const DELETE = route(async (req: Request) => {
  await enforceCsrf(req);
  const { user, claims } = await requireAuth();
  await revokeAllSessions(user.id, claims.sid);
  return jsonOk({ revoked: 'all-other-devices' });
});
