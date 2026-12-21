'use client';

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/client/api';
import { useAuth } from '@/components/providers';
import { Badge, Spinner } from '@/components/ui/primitives';

const MATRIX: Array<{ area: string; item: string; state: 'implemented' | 'partial' | 'not-implemented' | 'gated'; note: string }> = [
  { area: 'Chart', item: 'Candles, bars, line, area, baseline', state: 'implemented', note: 'lightweight-charts v5 series' },
  { area: 'Chart', item: 'Heikin Ashi, Renko, Range bars, Line break', state: 'implemented', note: 'client-side transform fed by provider OHLCV' },
  { area: 'Chart', item: 'Hollow candles, Kagi, Point & Figure', state: 'not-implemented', note: 'disabled in the chart-type menu' },
  { area: 'Chart', item: 'Drawing tools', state: 'implemented', note: '12 tools, persisted per symbol/timeframe for signed-in users' },
  { area: 'Chart', item: 'Ellipse / brush tools', state: 'not-implemented', note: 'rendered disabled' },
  { area: 'Chart', item: 'Multi-chart workspace (2–8)', state: 'partial', note: 'layout save API + single-chart workspace; grid renderer not wired yet' },
  { area: 'Indicators', item: 'Registry with MT5 equivalents', state: 'implemented', note: 'server-side compute shared by chart, signals, scanner, backtest' },
  { area: 'Indicators', item: 'Custom formula builder', state: 'not-implemented', note: 'sandboxed parser planned; no JS evaluation exists in this build' },
  { area: 'Signals', item: 'Confluence engine with levels and R:R', state: 'implemented', note: 'confidence is a confluence score, not a probability' },
  { area: 'Scanner', item: 'Multi-symbol, multi-timeframe rule scan', state: 'implemented', note: 'plan-limited symbol counts' },
  { area: 'AI', item: 'Deterministic analysis engine', state: 'implemented', note: 'always available, labelled by data status' },
  { area: 'AI', item: 'LLM providers (OpenAI / Anthropic / custom)', state: 'partial', note: 'server-side adapters; requires keys and Pro plan' },
  { area: 'Backtest', item: 'Metrics, walk-forward, Monte Carlo', state: 'implemented', note: 'walk-forward/MC gated to Pro+' },
  { area: 'Trading', item: 'Paper trading', state: 'implemented', note: 'virtual balance, margin, SL/TP validation' },
  { area: 'Trading', item: 'MT5 market data', state: 'partial', note: 'needs a reachable gateway URL + token' },
  { area: 'Trading', item: 'MT5 order execution', state: 'gated', note: 'execution paths not wired; default analysis-only mode' },
  { area: 'Alerts', item: 'In-app + signed webhook delivery', state: 'implemented', note: 'webhook requires WEBHOOK_SIGNING_SECRET' },
  { area: 'Alerts', item: 'Email / Telegram / WhatsApp delivery', state: 'not-implemented', note: 'queued status only, no delivery' },
  { area: 'Accounts', item: 'JWT access + rotating refresh, CSRF', state: 'implemented', note: 'httpOnly cookies, per-device sessions' },
  { area: 'Accounts', item: 'Google OAuth', state: 'not-implemented', note: 'email/password only' },
  { area: 'Billing', item: 'Plans + entitlements + admin activation', state: 'implemented', note: 'enforced in every premium route' },
  { area: 'Billing', item: 'Checkout session creation', state: 'not-implemented', note: 'verified webhooks only; no simulated payments' },
  { area: 'Admin', item: 'Users, flags, audit, announcements, payments', state: 'implemented', note: 'RBAC; admin/super-admin separation' },
  { area: 'News', item: 'News feed', state: 'not-implemented', note: 'no provider adapter, tab shows an honest empty state' },
];

const TONE = {
  implemented: 'bull',
  partial: 'warn',
  'not-implemented': 'bear',
  gated: 'info',
} as const;

export default function StatusPage() {
  const { session } = useAuth();
  const health = useQuery({
    queryKey: ['health-public'],
    queryFn: () =>
      api.get<{
        status: string;
        database: { ok: boolean; target: string };
        providers: Array<{ id: string; label: string; configured: boolean; inChain: boolean; status: string }>;
        aiProviders: Array<{ id: string; label: string; configured: boolean }>;
        mt5Gateway: { reachable: boolean; connected: boolean; message: string };
        warnings: string[];
      }>('/api/health'),
    refetchInterval: 30000,
  });

  const mt5 = useQuery({
    queryKey: ['mt5-status'],
    queryFn: () => api.get<{ implemented: Record<string, boolean>; execution: { mode: string; liveEnabled: boolean }; limitations: string[] }>('/api/mt5/status'),
    enabled: Boolean(session?.authenticated),
  });

  return (
    <main className="min-h-[100dvh] bg-[#0b0e14] px-4 py-6 text-slate-300">
      <div className="mx-auto max-w-5xl space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-[10px] uppercase tracking-[0.3em] text-cyan-400/80">Transparency</p>
            <h1 className="text-lg font-semibold text-slate-100">Implementation status</h1>
            <p className="mt-1 max-w-2xl text-[11px] leading-relaxed text-slate-500">
              The terminal refuses to display features it does not have. This page is generated from the same
              matrix maintained in the repository docs.
            </p>
          </div>
          <div className="flex gap-1">
            <Link href="/terminal" className="q-btn">Terminal</Link>
            <Link href="/docs" className="q-btn">Docs</Link>
          </div>
        </div>

        <section className="q-panel p-3">
          <h2 className="mb-2 text-[11px] uppercase tracking-wider text-slate-500">Live service probe</h2>
          {health.isLoading && <Spinner label="Probing services…" />}
          {health.data && (
            <div className="space-y-1 text-[11px]">
              <p>Platform: <Badge tone={health.data.status === 'ok' ? 'bull' : 'bear'}>{health.data.status}</Badge></p>
              <p>Database: <Badge tone={health.data.database.ok ? 'bull' : 'bear'}>{health.data.database.ok ? 'ok' : 'down'}</Badge> <span className="text-slate-600">{health.data.database.target}</span></p>
              {health.data.providers.map((p) => (
                <p key={p.id}>
                  {p.label}: <Badge tone={p.inChain ? (p.configured ? 'bull' : 'warn') : 'neutral'}>{p.inChain ? p.status : 'idle'}</Badge>
                </p>
              ))}
              {health.data.warnings.map((warning, i) => <p key={i} className="text-amber-300/80">{warning}</p>)}
            </div>
          )}
        </section>

        {session?.authenticated && mt5.data && (
          <section className="q-panel p-3 text-[11px]">
            <h2 className="mb-2 text-[11px] uppercase tracking-wider text-slate-500">MT5 gateway</h2>
            <p>Execution mode: <span className="q-mono">{mt5.data.execution.mode}</span> · live enabled: {mt5.data.execution.liveEnabled ? 'yes' : 'no'}</p>
            <ul className="mt-1 grid gap-x-4 gap-y-0.5 sm:grid-cols-2">
              {Object.entries(mt5.data.implemented).map(([key, value]) => (
                <li key={key} className="flex justify-between">
                  <span className="text-slate-400">{key}</span>
                  <span className={value ? 'text-emerald-400' : 'text-amber-300'}>{value ? 'implemented' : 'not wired'}</span>
                </li>
              ))}
            </ul>
            {mt5.data.limitations.map((limitation, i) => <p key={i} className="mt-1 text-[10px] text-slate-500">• {limitation}</p>)}
          </section>
        )}

        <section className="overflow-x-auto rounded-lg border border-[#252d3a]">
          <table className="q-table">
            <thead><tr><th>Area</th><th>Capability</th><th>State</th><th>Notes</th></tr></thead>
            <tbody>
              {MATRIX.map((row) => (
                <tr key={`${row.area}-${row.item}`}>
                  <td className="text-slate-500">{row.area}</td>
                  <td className="text-slate-200">{row.item}</td>
                  <td><Badge tone={TONE[row.state]}>{row.state}</Badge></td>
                  <td className="text-slate-500">{row.note}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        <p className="text-[10px] leading-relaxed text-slate-600">
          Data status labels are produced per response: LIVE, DELAYED, HISTORICAL, CACHED, SIMULATED or
          UNAVAILABLE. Synthetic series are never presented as market data and no price shown here is hardcoded.
        </p>
      </div>
    </main>
  );
}
