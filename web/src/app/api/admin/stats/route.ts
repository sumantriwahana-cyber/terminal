import { route, jsonOk } from '@/lib/api/http';
import { requireAdmin } from '@/lib/auth/guard';
import { db } from '@/lib/db/ready';
import { getProviderStatus } from '@/lib/market/service';
import { aiProviderStatus } from '@/lib/ai/providers';
import { INDICATOR_COUNT } from '@/lib/indicators/registry';

export const runtime = 'nodejs';

export const GET = route(async () => {
  await requireAdmin();
  const client = await db();
  const dayStart = new Date().setUTCHours(0, 0, 0, 0);
  const monthStart = dayStart - 30 * 86400 * 1000;

  const [users, plans, subs, revenue, aiToday, backtestsToday, alertsActive, watchlists, positions, audit, signupsByDay] = await Promise.all([
    client.get<{ c: number }>('SELECT COUNT(*) AS c FROM users'),
    client.all<{ plan: string; c: number }>('SELECT plan, COUNT(*) AS c FROM users GROUP BY plan'),
    client.get<{ c: number }>("SELECT COUNT(*) AS c FROM subscriptions WHERE status = 'active'"),
    client.get<{ total: number | null }>("SELECT SUM(amount) AS total FROM payments WHERE status = 'paid'"),
    client.get<{ c: number }>("SELECT COUNT(*) AS c FROM usage_events WHERE kind = 'ai_analysis' AND created_at >= ?", [dayStart]),
    client.get<{ c: number }>("SELECT COUNT(*) AS c FROM usage_events WHERE kind = 'backtest' AND created_at >= ?", [dayStart]),
    client.get<{ c: number }>("SELECT COUNT(*) AS c FROM alerts WHERE status = 'active'"),
    client.get<{ c: number }>("SELECT COUNT(*) AS c FROM watchlists"),
    client.get<{ c: number }>("SELECT COUNT(*) AS c FROM paper_positions WHERE status = 'open'"),
    client.all('SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT 20'),
    client.all<{ created_at: number }>('SELECT created_at FROM users WHERE created_at >= ?', [monthStart]),
  ]);

  // Group signups by UTC calendar day in application code so the result is identical
  // on SQLite and PostgreSQL (no dialect-specific date formatting).
  const signupsByDayBuckets = new Map<string, number>();
  for (const row of signupsByDay) {
    const day = new Date(Number(row.created_at)).toISOString().slice(0, 10);
    signupsByDayBuckets.set(day, (signupsByDayBuckets.get(day) ?? 0) + 1);
  }
  const signups = [...signupsByDayBuckets.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([day, c]) => ({ day, c }));

  return jsonOk({
    users: {
      total: users?.c ?? 0,
      planDistribution: plans,
      signupsLast30Days: signups,
      activeSubscriptions: subs?.c ?? 0,
      newToday: await client.get<{ c: number }>('SELECT COUNT(*) AS c FROM users WHERE created_at >= ?', [dayStart]),
    },
    revenue: { lifetimePaidAmount: Number(revenue?.total ?? 0), currency: 'USD' },
    usage: {
      aiAnalysesToday: aiToday?.c ?? 0,
      backtestsToday: backtestsToday?.c ?? 0,
      activeAlerts: alertsActive?.c ?? 0,
      watchlists: watchlists?.c ?? 0,
      openPaperPositions: positions?.c ?? 0,
    },
    platform: {
      indicators: INDICATOR_COUNT,
      marketProviders: getProviderStatus(),
      aiProviders: aiProviderStatus(),
      executionMode: process.env.MT5_EXECUTION_MODE ?? 'analysis_only',
      liveExecutionEnabled: process.env.MT5_ALLOW_LIVE_EXECUTION === 'true',
    },
    auditTrail: audit,
  });
});
