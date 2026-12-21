import { z } from 'zod';
import { route, jsonOk, parseBody, rateLimit, clientIp } from '@/lib/api/http';
import { registerUser } from '@/lib/auth/service';
import { db } from '@/lib/db/ready';
import { createSession, setSessionCookies } from '@/lib/auth/session';
import { sendVerificationEmail } from '@/lib/mail/templates';

export const runtime = 'nodejs';

const schema = z.object({
  email: z.string().email().max(200),
  password: z.string().min(10).max(200),
  name: z.string().min(1).max(80),
});

export const POST = route(async (req: Request) => {
  rateLimit(`register:${clientIp(req)}`, 8, 60_000);
  const body = await parseBody(req, schema);
  const client = await db();
  const flag = await client.get<{ value: string }>("SELECT value FROM feature_flags WHERE key = 'signup_enabled'");
  if (flag && flag.value === 'false') {
    return jsonOk({ registered: false, message: 'Registration is temporarily disabled by the administrator.' });
  }
  const result = await registerUser(body);
  await sendVerificationEmail(result.user.email, result.verificationToken ?? '');
  const tokens = await createSession(
    { id: result.user.id, email: result.user.email, role: result.user.role, plan: result.user.plan },
    { userAgent: req.headers.get('user-agent'), ip: clientIp(req) },
  );
  await setSessionCookies(tokens);
  return jsonOk({
    user: result.user,
    emailVerificationRequired: true,
    warnings: result.warnings,
    csrfToken: tokens.csrfToken,
  });
});
