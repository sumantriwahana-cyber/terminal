import { createHmac, timingSafeEqual } from 'node:crypto';
import { route, jsonOk, ApiError } from '@/lib/api/http';
import { db } from '@/lib/db/ready';
import { newId } from '@/lib/db/client';
import { PLANS, type PlanId } from '@/lib/billing/plans';

export const runtime = 'nodejs';

function verifyStripe(raw: string, signature: string | null): boolean {
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!secret || !signature) return false;
  const parts = Object.fromEntries(signature.split(',').map((p) => p.split('=') as [string, string]));
  if (!parts.t || !parts.v1) return false;
  const expected = createHmac('sha256', secret).update(`${parts.t}.${raw}`).digest('hex');
  return expected.length === parts.v1.length && timingSafeEqual(Buffer.from(expected), Buffer.from(parts.v1));
}

function verifyXendit(raw: string, token: string | null): boolean {
  const secret = process.env.XENDIT_CALLBACK_TOKEN;
  return Boolean(secret && token && secret === token);
}

function verifyMidtrans(orderId: string, statusCode: string, grossAmount: string, signatureKey: string | null): boolean {
  const serverKey = process.env.MIDTRANS_SERVER_KEY;
  if (!serverKey || !signatureKey) return false;
  const expected = createHmac('sha512', serverKey).update(`${orderId}${statusCode}${grossAmount}${serverKey}`).digest('hex');
  return signatureKey === expected;
}

/**
 * Payment webhooks.
 * Until a provider signature verifies, the request is rejected — no plan is
 * ever upgraded on an unverified callback.
 */
export const POST = route(async (req: Request) => {
  const raw = await req.text();
  const url = new URL(req.url);
  const provider = url.searchParams.get('provider') ?? 'stripe';
  let payload: Record<string, unknown>;
  try {
    payload = JSON.parse(raw) as Record<string, unknown>;
  } catch {
    throw new ApiError('Invalid JSON payload', 400, 'BAD_WEBHOOK');
  }

  const verified =
    provider === 'stripe'
      ? verifyStripe(raw, req.headers.get('stripe-signature'))
      : provider === 'xendit'
        ? verifyXendit(raw, req.headers.get('x-callback-token'))
        : verifyMidtrans(String(payload.order_id ?? ''), String(payload.status_code ?? ''), String(payload.gross_amount ?? ''), payload.signature_key as string | null);

  if (!verified) {
    // Record the rejected attempt for the audit trail, then fail closed.
    const client = await db();
    await client.run('INSERT INTO audit_logs (id, user_id, action, target, ip, meta_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)', [
      newId(), null, 'payment.webhook_rejected', provider, req.headers.get('x-forwarded-for'), JSON.stringify({ reason: 'signature' }), Date.now(),
    ]);
    throw new ApiError('Webhook signature verification failed', 401, 'WEBHOOK_UNVERIFIED');
  }

  const status = String(payload.status ?? payload.transaction_status ?? payload.event ?? '');
  const paid = /paid|succeeded|settlement|capture|completed/i.test(status);
  const email = String(
    (payload.customer as { email?: string } | undefined)?.email ??
      (payload.data as { customer_email?: string } | undefined)?.customer_email ??
      payload.customer_email ??
      '',
  ).toLowerCase();
  const planCandidate = String((payload.metadata as { plan?: string } | undefined)?.plan ?? payload.plan ?? 'basic') as PlanId;

  const client = await db();
  if (!paid) {
    return jsonOk({ received: true, applied: false, reason: 'not_a_success_state' });
  }
  if (!email || !(planCandidate in PLANS)) {
    return jsonOk({ received: true, applied: false, reason: 'missing_email_or_plan' });
  }

  const user = await client.get<{ id: string }>('SELECT id FROM users WHERE email = ?', [email]);
  if (!user) {
    return jsonOk({ received: true, applied: false, reason: 'unknown_customer' });
  }

  const nowMs = Date.now();
  const expires = nowMs + 30 * 24 * 3600 * 1000;
  await client.run('UPDATE users SET plan = ?, updated_at = ? WHERE id = ?', [planCandidate, nowMs, user.id]);
  await client.run(
    'INSERT INTO subscriptions (id, user_id, plan, status, started_at, expires_at, auto_renew, provider, provider_ref, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    [newId(), user.id, planCandidate, 'active', nowMs, expires, 1, provider, String(payload.id ?? ''), nowMs, nowMs],
  );
  await client.run(
    'INSERT INTO payments (id, user_id, invoice_no, amount, currency, status, provider, provider_ref, created_at, paid_at, raw_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    [newId(), user.id, `INV-${nowMs}`, Number(payload.amount ?? 0), String(payload.currency ?? 'USD'), 'paid', provider, String(payload.id ?? ''), nowMs, nowMs, raw.slice(0, 8000)],
  );
  await client.run('INSERT INTO audit_logs (id, user_id, action, target, ip, meta_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)', [
    newId(), user.id, 'payment.webhook_applied', planCandidate, req.headers.get('x-forwarded-for'), JSON.stringify({ provider }), nowMs,
  ]);

  return jsonOk({ received: true, applied: true, plan: planCandidate });
});
