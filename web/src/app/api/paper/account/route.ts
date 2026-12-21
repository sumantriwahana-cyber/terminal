import { route, jsonOk } from '@/lib/api/http';
import { requireFeature, enforceCsrf } from '@/lib/auth/guard';
import { getAccountState, resetAccount } from '@/lib/paper/engine';

export const runtime = 'nodejs';

export const GET = route(async () => {
  const { user } = await requireFeature('paper.trading');
  const state = await getAccountState(user.id);
  return jsonOk(state);
});

export const DELETE = route(async (req: Request) => {
  await enforceCsrf(req);
  const { user } = await requireFeature('paper.trading');
  await resetAccount(user.id);
  const state = await getAccountState(user.id);
  return jsonOk({ reset: true, state });
});
