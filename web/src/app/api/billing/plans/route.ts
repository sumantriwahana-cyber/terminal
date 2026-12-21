import { route, jsonOk } from '@/lib/api/http';
import { PLANS, PLAN_COMPARISON, PLAN_ORDER } from '@/lib/billing/plans';

export const runtime = 'nodejs';

export const GET = route(async () => {
  return jsonOk({
    plans: PLAN_ORDER.map((id) => PLANS[id]),
    admin: PLANS.admin,
    comparison: PLAN_COMPARISON,
    paymentProviders: {
      midtrans: Boolean(process.env.MIDTRANS_SERVER_KEY),
      xendit: Boolean(process.env.XENDIT_SECRET_KEY),
      stripe: Boolean(process.env.STRIPE_SECRET_KEY),
    },
    note: 'Prices are configuration values, not live payment-provider quotes. Checkout requires a verified provider webhook.',
  });
});
