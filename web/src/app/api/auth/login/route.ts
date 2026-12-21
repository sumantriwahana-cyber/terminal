import { z } from 'zod';
import { route, jsonOk, parseBody, rateLimit, clientIp, ApiError } from '@/lib/api/http';
import { authenticate } from '@/lib/auth/service';
import { createSession, setSessionCookies } from '@/lib/auth/session';

export const runtime = 'nodejs';

const schema = z.object({ email: z.string().email(), password: z.string().min(1).max(200) });

export const POST = route(async (req: Request) => {
  const ip = clientIp(req);
  rateLimit(`login:${ip}`, 10, 60_000);
  const body = await parseBody(req, schema);
  rateLimit(`login:email:${body.email.toLowerCase()}`, 6, 60_000);
  const user = await authenticate(body.email, body.password);
  if (user.banned) throw new ApiError('This account is suspended', 403, 'ACCOUNT_BANNED');
  const tokens = await createSession(
    { id: user.id, email: user.email, role: user.role, plan: user.plan },
    { userAgent: req.headers.get('user-agent'), ip },
  );
  await setSessionCookies(tokens);
  return jsonOk({ user, csrfToken: tokens.csrfToken });
});
