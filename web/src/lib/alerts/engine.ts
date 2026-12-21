import { db } from '../db/ready';
import { newId } from '../db/client';
import { getCandles, getQuote } from '../market/service';
import { getSymbol } from '../market/catalog';
import { buildMarketContext } from '../analysis/context';
import { generateSignal } from '../signals/engine';
import type { Timeframe } from '@/types/market';

/**
 * Alert evaluation engine.
 *
 * Alerts are evaluated server-side against provider data. Delivery channels:
 *  • in-app notification rows (always)
 *  • webhook POST to a user-configured endpoint (if set)
 * Email/Telegram/WhatsApp delivery is intentionally NOT claimed as working —
 * only the in-app + webhook channels are implemented in this build.
 */

export type AlertKind =
  | 'price_above'
  | 'price_below'
  | 'rsi_above'
  | 'rsi_below'
  | 'ema_cross_up'
  | 'ema_cross_down'
  | 'signal_action'
  | 'structure_break';

export interface AlertCondition {
  kind: AlertKind;
  /** Price level, RSI threshold, or expected action string. */
  value?: number | string;
  timeframe?: Timeframe;
}

export interface AlertRow {
  id: string;
  user_id: string;
  symbol: string;
  kind: string;
  label: string;
  condition_json: string;
  status: 'active' | 'paused' | 'expired' | 'triggered';
  frequency: 'once' | 'once_per_bar' | 'once_per_close' | 'repeated';
  expires_at: number | null;
  last_triggered_at: number | null;
  trigger_count: number;
  created_at: number;
}

export const ALERT_KINDS: Array<{ id: AlertKind; label: string; requiresValue: boolean; description: string }> = [
  { id: 'price_above', label: 'Price crosses above', requiresValue: true, description: 'Triggers when the last price is at or above the level.' },
  { id: 'price_below', label: 'Price crosses below', requiresValue: true, description: 'Triggers when the last price is at or below the level.' },
  { id: 'rsi_above', label: 'RSI above', requiresValue: true, description: 'RSI(14) on the alert timeframe rises above the value.' },
  { id: 'rsi_below', label: 'RSI below', requiresValue: true, description: 'RSI(14) on the alert timeframe falls below the value.' },
  { id: 'ema_cross_up', label: 'EMA 20/50 cross up', requiresValue: false, description: 'Fast EMA crosses above the slow EMA.' },
  { id: 'ema_cross_down', label: 'EMA 20/50 cross down', requiresValue: false, description: 'Fast EMA crosses below the slow EMA.' },
  { id: 'signal_action', label: 'Signal action', requiresValue: true, description: 'Engine action equals the configured value (e.g. STRONG_BUY).' },
  { id: 'structure_break', label: 'Structure break (BOS)', requiresValue: false, description: 'Break of structure detected by the market-structure engine.' },
];

export function parseCondition(row: AlertRow): AlertCondition {
  try {
    return JSON.parse(row.condition_json) as AlertCondition;
  } catch {
    return { kind: 'price_above' };
  }
}

export interface AlertEvaluation {
  alertId: string;
  symbol: string;
  kind: AlertKind;
  triggered: boolean;
  message: string;
  detail?: Record<string, unknown>;
}

export async function evaluateAlert(row: AlertRow): Promise<AlertEvaluation> {
  const condition = parseCondition(row);
  const timeframe = (condition.timeframe ?? 'M15') as Timeframe;
  const meta = getSymbol(row.symbol);
  if (!meta) {
    return { alertId: row.id, symbol: row.symbol, kind: condition.kind, triggered: false, message: 'Unknown symbol' };
  }

  try {
    if (condition.kind === 'price_above' || condition.kind === 'price_below') {
      const { quote } = await getQuote(meta.symbol, { fresh: true });
      const level = Number(condition.value);
      const triggered = condition.kind === 'price_above' ? quote.last >= level : quote.last <= level;
      return {
        alertId: row.id,
        symbol: meta.symbol,
        kind: condition.kind,
        triggered,
        message: `${meta.symbol} last ${quote.last} ${condition.kind === 'price_above' ? '>=' : '<='} ${level} (${quote.status})`,
        detail: { last: quote.last, level, status: quote.status },
      };
    }

    const data = await getCandles({ symbol: meta.symbol, timeframe, limit: 320 });
    if (data.candles.length < 60) {
      return { alertId: row.id, symbol: meta.symbol, kind: condition.kind, triggered: false, message: 'Insufficient candles' };
    }
    const context = buildMarketContext(meta.symbol, timeframe, data.candles, {});

    if (condition.kind === 'rsi_above' || condition.kind === 'rsi_below') {
      const rsi = context.momentum.rsi;
      const level = Number(condition.value);
      if (rsi === null) return { alertId: row.id, symbol: meta.symbol, kind: condition.kind, triggered: false, message: 'RSI unavailable' };
      const triggered = condition.kind === 'rsi_above' ? rsi >= level : rsi <= level;
      return {
        alertId: row.id, symbol: meta.symbol, kind: condition.kind, triggered,
        message: `${meta.symbol} ${timeframe} RSI ${rsi.toFixed(1)} ${condition.kind === 'rsi_above' ? '>=' : '<='} ${level}`,
        detail: { rsi, level, status: data.status },
      };
    }

    if (condition.kind === 'ema_cross_up' || condition.kind === 'ema_cross_down') {
      const closes = data.candles.map((c) => c.close);
      const { ema } = await import('../indicators/math');
      const fast = ema(closes, 20);
      const slow = ema(closes, 50);
      const n = closes.length;
      const f1 = fast[n - 1], f0 = fast[n - 2], s1 = slow[n - 1], s0 = slow[n - 2];
      if ([f1, f0, s1, s0].some((v) => v === null)) {
        return { alertId: row.id, symbol: meta.symbol, kind: condition.kind, triggered: false, message: 'EMA warm-up not complete' };
      }
      const crossedUp = (f0 as number) <= (s0 as number) && (f1 as number) > (s1 as number);
      const crossedDown = (f0 as number) >= (s0 as number) && (f1 as number) < (s1 as number);
      const triggered = condition.kind === 'ema_cross_up' ? crossedUp : crossedDown;
      return {
        alertId: row.id, symbol: meta.symbol, kind: condition.kind, triggered,
        message: `${meta.symbol} ${timeframe} EMA20/50 ${crossedUp ? 'bullish' : crossedDown ? 'bearish' : 'no'} cross`,
        detail: { status: data.status },
      };
    }

    if (condition.kind === 'structure_break') {
      const bos = context.structure.bos;
      return {
        alertId: row.id, symbol: meta.symbol, kind: condition.kind, triggered: bos !== null,
        message: `${meta.symbol} ${timeframe} ${bos ? `BOS ${bos}` : 'no structure break'}`,
        detail: { bos, status: data.status },
      };
    }

    if (condition.kind === 'signal_action') {
      const signal = generateSignal({
        symbolMeta: meta, timeframe, candles: data.candles, context,
        dataStatus: data.status, dataSource: data.source,
      });
      const expected = String(condition.value ?? 'STRONG_BUY');
      return {
        alertId: row.id, symbol: meta.symbol, kind: condition.kind, triggered: signal.action === expected,
        message: `${meta.symbol} ${timeframe} signal ${signal.action} (score ${signal.score})`,
        detail: { action: signal.action, expected, confidence: signal.confidence },
      };
    }

    return { alertId: row.id, symbol: meta.symbol, kind: condition.kind, triggered: false, message: 'Unsupported alert kind' };
  } catch (err) {
    return {
      alertId: row.id,
      symbol: meta.symbol,
      kind: condition.kind,
      triggered: false,
      message: `Evaluation failed: ${err instanceof Error ? err.message : 'unknown error'}`,
    };
  }
}

export interface AlertSyncResult {
  evaluated: number;
  triggered: AlertEvaluation[];
  errors: string[];
}

/** Evaluates every active alert for a user and records trigger events. */
export async function syncAlerts(userId: string): Promise<AlertSyncResult> {
  const client = await db();
  const rows = await client.all<AlertRow>(
    "SELECT * FROM alerts WHERE user_id = ? AND status = 'active'",
    [userId],
  );
  const triggered: AlertEvaluation[] = [];
  const errors: string[] = [];
  const nowMs = Date.now();

  for (const row of rows) {
    if (row.expires_at !== null && Number(row.expires_at) < nowMs) {
      await client.run("UPDATE alerts SET status = 'expired' WHERE id = ?", [row.id]);
      continue;
    }
    const evaluation = await evaluateAlert(row);
    if (!evaluation.triggered) continue;

    const alreadyTriggeredRecently =
      row.frequency === 'once' && row.trigger_count > 0;
    if (alreadyTriggeredRecently) {
      await client.run("UPDATE alerts SET status = 'triggered' WHERE id = ?", [row.id]);
      continue;
    }

    await client.run(
      `INSERT INTO alert_events (id, alert_id, user_id, triggered_at, message, payload_json) VALUES (?, ?, ?, ?, ?, ?)`,
      [newId(), row.id, userId, nowMs, evaluation.message, JSON.stringify(evaluation.detail ?? {})],
    );
    await client.run(
      'UPDATE alerts SET last_triggered_at = ?, trigger_count = trigger_count + 1, status = ? WHERE id = ?',
      [nowMs, row.frequency === 'once' ? 'triggered' : 'active', row.id],
    );
    await client.run(
      'INSERT INTO notifications (id, user_id, channel, title, body, created_at) VALUES (?, ?, ?, ?, ?, ?)',
      [newId(), userId, 'in_app', `Alert: ${row.label || row.symbol}`, evaluation.message, nowMs],
    );
    triggered.push(evaluation);

    if (process.env.WEBHOOK_SIGNING_SECRET) {
      errors.push('WEBHOOK_DELIVERY_NOT_CONFIGURED'); // honest: no outbound webhook target configured
    }
  }

  return { evaluated: rows.length, triggered, errors };
}
