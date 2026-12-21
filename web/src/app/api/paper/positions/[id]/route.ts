import { z } from 'zod';
import { route, jsonOk, parseBody } from '@/lib/api/http';
import { requireFeature, enforceCsrf } from '@/lib/auth/guard';
import { closePosition, modifyPosition } from '@/lib/paper/engine';

export const runtime = 'nodejs';

const closeSchema = z.object({ fraction: z.number().gt(0).max(1).default(1) });
const patchSchema = z.object({
  stopLoss: z.number().positive().nullable().optional(),
  takeProfit: z.number().positive().nullable().optional(),
});

export const POST = route(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  await enforceCsrf(req);
  const { user } = await requireFeature('paper.trading');
  const { id } = await ctx.params;
  const body = await parseBody(req, closeSchema);
  const result = await closePosition(user.id, id, body.fraction);
  return jsonOk(result);
});

export const PATCH = route(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  await enforceCsrf(req);
  const { user } = await requireFeature('paper.trading');
  const { id } = await ctx.params;
  const patch = await parseBody(req, patchSchema);
  const position = await modifyPosition(user.id, id, patch);
  return jsonOk({ position });
});
