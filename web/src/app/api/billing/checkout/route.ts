import { z } from 'zod';
import { route, jsonOk, parseBody, ApiError } from '@/lib/api/http';
import { requireAuth } from '@/lib/auth/guard';
import { PLANS, PLAN_ORDER } from '@/lib/billing/plans';
import { db } from '@/lib/db/ready';

export const runtime = 'nodejs';

const schema = z.object({ plan: z.enum(['basic', 'pro', 'premium']), provider: z.enum(['midtrans', 'xendit', 'stripe']).optional() });

/**
 * Checkout is intentionally gated: a subscription is only activated by a
 * verified provider webhook. Without provider credentials this endpoint tells
 * the truth instead of simulating a successful payment.
 */
export const POST = route(async (req: Request) => {
  const { user } = await requireAuth();
  const body = await parseBody(req, schema);
  const plan = PLANS[body.plan];
  const client = await db();
  const flag = await client.get<{ value: string }>("SELECT value FROM feature_flags WHERE key = 'payments_enabled'");
  const enabled = flag?.value === 'true';
  const providerConfigured = {
    midtrans: Boolean(process.env.MIDTRANS_SERVER_KEY),
    xendit: Boolean(process.env.XENDIT_SECRET_KEY),
    stripe: Boolean(process.env.STRIPE_SECRET_KEY),
  };
  const provider = body.provider ?? (providerConfigured.midtrans ? 'midtrans' : providerConfigured.xendit ? 'xendit' : 'stripe');

  if (!enabled || !providerConfigured[provider]) {
    return jsonOk({
      status: 'not_available',
      message:
        'Payment gateway is not configured on this deployment. Subscriptions can only be activated by an admin or by a verified provider webhook — no simulated payments are accepted.',
      plan: { id: plan.id, name: plan.name, priceMonthlyUsd: plan.priceMonthlyUsd },
      user: { id: user.id, plan: user.plan },
      requiredEnv: provider === 'midtrans' ? ['MIDTRANS_SERVER_KEY'] : provider === 'xendit' ? ['XENDIT_SECRET_KEY', 'XENDIT_CALLBACK_TOKEN'] : ['STRIPE_SECRET_KEY', 'STRIPE_WEBHOOK_SECRET'],
      availablePlans: PLAN_ORDER,
    });
  }

  throw new ApiError(
    `Checkout session creation for ${provider} is not implemented in this build. Add the provider adapter in src/lib/billing/providers and enable the payments_enabled flag.`,
    501,
    'NOT_IMPLEMENTED',
  );
});
