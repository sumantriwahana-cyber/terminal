import { route, jsonOk } from '@/lib/api/http';
import { requireAuth, enforceCsrf } from '@/lib/auth/guard';
import { deleteAccount } from '@/lib/auth/service';
import { clearSessionCookies } from '@/lib/auth/session';

export const runtime = 'nodejs';

export const DELETE = route(async (req: Request) => {
  await enforceCsrf(req);
  const { user } = await requireAuth();
  await deleteAccount(user.id);
  await clearSessionCookies();
  return jsonOk({ deleted: true, message: 'Account data was purged and all sessions revoked.' });
});
