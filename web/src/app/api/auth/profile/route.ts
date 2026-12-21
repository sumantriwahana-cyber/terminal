import { z } from 'zod';
import { route, jsonOk, parseBody } from '@/lib/api/http';
import { requireAuth, enforceCsrf } from '@/lib/auth/guard';
import { updateProfile } from '@/lib/auth/service';

export const runtime = 'nodejs';
const schema = z.object({
  name: z.string().min(1).max(80).optional(),
  timezone: z.string().max(64).optional(),
  locale: z.string().max(16).optional(),
});

export const PATCH = route(async (req: Request) => {
  await enforceCsrf(req);
  const { user } = await requireAuth();
  const patch = await parseBody(req, schema);
  const updated = await updateProfile(user.id, patch);
  return jsonOk({ user: updated });
});
