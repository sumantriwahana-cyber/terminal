import { z } from 'zod';
import { route, jsonOk, parseBody } from '@/lib/api/http';
import { verifyEmailToken } from '@/lib/auth/service';

export const runtime = 'nodejs';
const schema = z.object({ token: z.string().min(10).max(200) });

export const POST = route(async (req: Request) => {
  const { token } = await parseBody(req, schema);
  const user = await verifyEmailToken(token);
  return jsonOk({ user, verified: true });
});
