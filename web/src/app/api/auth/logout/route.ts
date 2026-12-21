import { route, jsonOk } from '@/lib/api/http';
import { clearSessionCookies, getAccessClaims, revokeSession } from '@/lib/auth/session';

export const runtime = 'nodejs';

export const POST = route(async () => {
  const claims = await getAccessClaims();
  if (claims?.sid) await revokeSession(claims.sid);
  await clearSessionCookies();
  return jsonOk({ signedOut: true });
});
