import { z } from 'zod';
import { route, jsonOk, parseBody } from '@/lib/api/http';
import { requireAuth, enforceCsrf } from '@/lib/auth/guard';
import { changePassword } from '@/lib/auth/service';
import { clearSessionCookies } from '@/lib/auth/session';

export const runtime = 'nodejs';
const schema = z.object({ currentPassword: z.string().min(1), newPassword: z.string().min(10).max(200) });

export const POST = route(async (req: Request) => {
  await enforceCsrf(req);
  const { user } = await requireAuth();
  const body = await parseBody(req, schema);
  await changePassword(user.id, body.currentPassword, body.newPassword);
  await clearSessionCookies();
  return jsonOk({ changed: true, reauthRequired: true });
});
