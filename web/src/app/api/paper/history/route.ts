import { z } from 'zod';
import { route, jsonOk, parseQuery } from '@/lib/api/http';
import { requireFeature } from '@/lib/auth/guard';
import { getHistory } from '@/lib/paper/engine';

export const runtime = 'nodejs';
const schema = z.object({ limit: z.string().optional() });

export const GET = route(async (req: Request) => {
  const { user } = await requireFeature('paper.trading');
  const { limit } = parseQuery(req, schema);
  const history = await getHistory(user.id, Math.min(500, Number(limit ?? 100) || 100));
  return jsonOk(history);
});
