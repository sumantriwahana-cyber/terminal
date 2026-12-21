import { z } from 'zod';
import { route, jsonOk, parseBody, rateLimit, clientIp } from '@/lib/api/http';
import { resetPassword } from '@/lib/auth/service';
import { clearSessionCookies } from '@/lib/auth/session';

export const runtime = 'nodejs';
const schema = z.object({ token: z.string().min(10).max(200), password: z.string().min(10).max(200) });

export const POST = route(async (req: Request) => {
  rateLimit(`reset:${clientIp(req)}`, 6, 60_000);
  const body = await parseBody(req, schema);
  await resetPassword(body.token, body.password);
  await clearSessionCookies();
  return jsonOk({ reset: true, message: 'Password updated. All existing sessions were revoked.' });
});
