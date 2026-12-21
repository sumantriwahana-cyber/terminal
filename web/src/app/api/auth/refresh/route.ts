import { cookies } from 'next/headers';
import { route, jsonOk, rateLimit, clientIp, unauthorized } from '@/lib/api/http';
import { REFRESH_COOKIE, rotateRefreshToken, setSessionCookies } from '@/lib/auth/session';

export const runtime = 'nodejs';

export const POST = route(async (req: Request) => {
  rateLimit(`refresh:${clientIp(req)}`, 60, 60_000);
  const jar = await cookies();
  const token = jar.get(REFRESH_COOKIE)?.value;
  if (!token) throw unauthorized('No refresh token');
  const rotated = await rotateRefreshToken(token);
  if (!rotated) throw unauthorized('Refresh token invalid or expired');
  await setSessionCookies(rotated);
  return jsonOk({ user: rotated.user, csrfToken: rotated.csrfToken });
});
