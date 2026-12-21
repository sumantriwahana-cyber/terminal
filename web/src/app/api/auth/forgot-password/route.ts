import { z } from 'zod';
import { route, jsonOk, parseBody, rateLimit, clientIp } from '@/lib/api/http';
import { requestPasswordReset } from '@/lib/auth/service';
import { sendPasswordResetEmail } from '@/lib/mail/templates';

export const runtime = 'nodejs';
const schema = z.object({ email: z.string().email() });

export const POST = route(async (req: Request) => {
  rateLimit(`forgot:${clientIp(req)}`, 5, 60_000);
  const { email } = await parseBody(req, schema);
  const result = await requestPasswordReset(email);
  if (result.token) await sendPasswordResetEmail(email, result.token);
  return jsonOk({ requested: true, message: 'If the address exists, a reset link has been sent.' });
});
