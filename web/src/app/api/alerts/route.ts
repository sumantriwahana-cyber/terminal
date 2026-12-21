import { z } from 'zod';
import { route, jsonOk, parseBody } from '@/lib/api/http';
import { requireAuth, enforceCsrf } from '@/lib/auth/guard';
import { db } from '@/lib/db/ready';
import { newId } from '@/lib/db/client';
import { ALERT_KINDS, type AlertRow } from '@/lib/alerts/engine';
import { limitsOf } from '@/lib/billing/plans';
import { badRequest } from '@/lib/api/http';
import { getSymbol } from '@/lib/market/catalog';
import { isTimeframe } from '@/lib/market/timeframes';

export const runtime = 'nodejs';

export const GET = route(async () => {
  const { user } = await requireAuth();
  const client = await db();
  const rows = await client.all<AlertRow>('SELECT * FROM alerts WHERE user_id = ? ORDER BY created_at DESC', [user.id]);
  return jsonOk({
    alerts: rows.map((r) => ({ ...r, expires_at: r.expires_at === null ? null : Number(r.expires_at), last_triggered_at: r.last_triggered_at === null ? null : Number(r.last_triggered_at) })),
    kinds: ALERT_KINDS,
    limits: { maxActiveAlerts: limitsOf(user.plan).maxActiveAlerts },
    channels: {
      inApp: 'implemented',
      webhook: process.env.WEBHOOK_SIGNING_SECRET ? 'configured' : 'not_configured',
      email: process.env.SMTP_HOST ? 'configured_relay_pending' : 'not_configured',
      telegram: process.env.TELEGRAM_BOT_TOKEN ? 'token_present_delivery_not_implemented' : 'not_configured',
      whatsapp: 'not_implemented',
    },
  });
});

const schema = z.object({
  symbol: z.string().min(1).max(24),
  kind: z.enum(['price_above', 'price_below', 'rsi_above', 'rsi_below', 'ema_cross_up', 'ema_cross_down', 'signal_action', 'structure_break']),
  label: z.string().max(120).optional(),
  value: z.union([z.number(), z.string()]).optional(),
  timeframe: z.string().max(6).optional(),
  frequency: z.enum(['once', 'once_per_bar', 'once_per_close', 'repeated']).default('once_per_bar'),
  expiresInHours: z.number().min(1).max(24 * 90).optional(),
});

export const POST = route(async (req: Request) => {
  await enforceCsrf(req);
  const { user } = await requireAuth();
  const body = await parseBody(req, schema);
  const client = await db();
  const meta = getSymbol(body.symbol);
  if (!meta) throw badRequest(`Unknown symbol ${body.symbol}`);
  if (body.timeframe && !isTimeframe(body.timeframe)) throw badRequest(`Unknown timeframe ${body.timeframe}`);

  const active = await client.get<{ c: number }>(
    "SELECT COUNT(*) AS c FROM alerts WHERE user_id = ? AND status = 'active'",
    [user.id],
  );
  const limits = limitsOf(user.plan);
  if ((active?.c ?? 0) >= limits.maxActiveAlerts) {
    throw badRequest(`Your plan allows ${limits.maxActiveAlerts} active alerts. Upgrade to add more.`);
  }

  const id = newId();
  const nowMs = Date.now();
  const condition = { kind: body.kind, value: body.value, timeframe: body.timeframe ?? 'M15' };
  await client.run(
    `INSERT INTO alerts (id, user_id, symbol, kind, label, condition_json, status, frequency, expires_at, trigger_count, created_at)
     VALUES (?, ?, ?, ?, ?, ?, 'active', ?, ?, 0, ?)`,
    [
      id, user.id, meta.symbol, body.kind, body.label ?? `${body.kind} ${meta.symbol}`,
      JSON.stringify(condition), body.frequency,
      body.expiresInHours ? nowMs + body.expiresInHours * 3_600_000 : null, nowMs,
    ],
  );
  const created = await client.get<AlertRow>('SELECT * FROM alerts WHERE id = ?', [id]);
  return jsonOk({ alert: created });
});
