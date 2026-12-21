import Link from 'next/link';

export const metadata = { title: 'Docs · Quantum AI Trading Terminal' };

const ENDPOINTS = [
  ['GET', '/api/health', 'Database, provider, AI and MT5 probe with warnings'],
  ['POST', '/api/auth/register · login · logout · refresh', 'Session lifecycle with CSRF double-submit'],
  ['GET', '/api/auth/me', 'Session snapshot: user, plan, limits, flags, announcement'],
  ['GET/PATCH', '/api/auth/profile · sessions · account', 'Profile, per-device sessions, account deletion'],
  ['GET', '/api/market/symbols?q=', 'Instrument search across asset classes'],
  ['GET', '/api/market/candles', 'OHLCV with status/source/warnings; timeframe-aware provider fallback'],
  ['GET', '/api/market/quote · quotes · overview · providers', 'Ticks, batch quotes, market overview, provider chain'],
  ['GET/POST', '/api/signals', 'Confluence signal with setup, levels, reasoning, expiry'],
  ['GET/POST', '/api/scanner', 'Rule catalog and multi-symbol scan'],
  ['GET/POST', '/api/ai/providers · analyze', 'Provider visibility and labelled analysis'],
  ['GET/POST', '/api/indicators · compute', 'Registry metadata and server-side indicator values'],
  ['POST', '/api/backtest', 'Metrics, trades, equity curve, walk-forward, Monte Carlo'],
  ['GET/POST', '/api/paper/account · positions · orders · history', 'Virtual broker with validation'],
  ['GET/POST', '/api/watchlists · layouts · drawings', 'Workspace persistence'],
  ['GET/POST/DELETE', '/api/alerts (+events)', 'Server-evaluated alerts and trigger history'],
  ['GET/POST', '/api/journal', 'Trade journal with R multiple derivation'],
  ['GET/POST', '/api/billing/plans · checkout · webhook', 'Entitlements, honest checkout gate, verified webhooks'],
  ['GET', '/api/mt5/status', 'Gateway probe, execution mode, implemented matrix'],
  ['GET/PATCH/POST', '/api/admin/stats · users · audit · flags · announcements · payments', 'RBAC console APIs'],
];

const PHASES = [
  { name: 'Phase 1 — foundation', state: 'done', body: 'Schema, migration runner, auth/session layer, provider chain, API envelope, health probe.' },
  { name: 'Phase 2 — market & indicators', state: 'done', body: 'Provider adapters, candle service, indicator registry, chart transforms, signals, scanner, backtest.' },
  { name: 'Phase 3 — terminal', state: 'done', body: 'Top bar, drawing rail, chart with panes, right tab panels, resizable bottom panel, layouts and drawings persistence.' },
  { name: 'Phase 4 — members & AI', state: 'done', body: 'Plans/entitlements, account and sessions UI, AI providers with deterministic fallback, admin console.' },
  { name: 'Phase 5 — hardening', state: 'in progress', body: 'Tests, rate limits, documentation, Docker/VPS guides and production checklist.' },
];

export default function DocsPage() {
  return (
    <main className="min-h-[100dvh] bg-[#0b0e14] px-4 py-6 text-slate-300">
      <div className="mx-auto max-w-4xl space-y-4">
        <header className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-[10px] uppercase tracking-[0.3em] text-cyan-400/80">Docs</p>
            <h1 className="text-lg font-semibold text-slate-100">Quantum AI Trading Terminal</h1>
            <p className="text-[11px] text-slate-500">Next.js 15 · route-handler API · SQL (SQLite dev / Postgres prod) · lightweight-charts v5</p>
          </div>
          <nav className="flex gap-1 text-[11px]">
            <Link href="/terminal" className="q-btn">Terminal</Link>
            <Link href="/status" className="q-btn">Status</Link>
            <Link href="/pricing" className="q-btn">Pricing</Link>
          </nav>
        </header>

        <section className="q-panel p-3 text-[11.5px] leading-relaxed">
          <h2 className="mb-1.5 text-[12px] font-semibold text-slate-100">Architecture</h2>
          <p className="text-slate-400">
            A single Next.js deployment serves the React terminal and the REST API. Market data flows through an
            ordered provider chain (<span className="q-mono">mt5gateway → twelvedata → finnhub → polygon → alphavantage → yahoo → synthetic</span>);
            the first provider that can serve a symbol/timeframe wins and the response records the provider and
            data status. Indicators, signals, the scanner and the backtester all share one math core so a
            SuperTrend flip means the same thing in every surface.
          </p>
          <p className="mt-1.5 text-slate-500">
            Persistence uses a dialect-neutral SQL layer: <span className="q-mono">node:sqlite</span> for local development and
            tests, <span className="q-mono">pg</span> + Postgres/Timescale in production. Migrations are plain SQL run
            by <span className="q-mono">scripts/migrate.ts</span> with an advisory lock and a schema_migrations table.
          </p>
          <pre className="q-mono mt-2 overflow-x-auto rounded border border-[#252d3a] bg-[#0d1420] p-2 text-[10px] text-slate-400">{`src/app            pages + API route handlers
src/components     terminal shell, chart, panels, UI primitives
src/lib/market     provider adapters + candle/quote service
src/lib/indicators registry + math (shared everywhere)
src/lib/signals    confluence engine
src/lib/backtest   simulator, walk-forward, Monte Carlo
src/lib/paper      virtual broker
src/lib/ai         provider abstraction + deterministic analyst
src/lib/auth       JWT sessions, guards, entitlements
src/lib/db         dialect-neutral client, migrations
db/migrations      SQL schema and seed-compatible data`}</pre>
        </section>

        <section className="q-panel p-3">
          <h2 className="mb-1.5 text-[12px] font-semibold text-slate-100">API surface</h2>
          <div className="overflow-x-auto">
            <table className="q-table">
              <thead><tr><th>Verb</th><th>Path</th><th>Purpose</th></tr></thead>
              <tbody>
                {ENDPOINTS.map(([verb, path, purpose]) => (
                  <tr key={path}>
                    <td className="q-mono text-cyan-300/80">{verb}</td>
                    <td className="q-mono text-slate-300">{path}</td>
                    <td className="text-slate-500">{purpose}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="q-panel p-3">
          <h2 className="mb-1.5 text-[12px] font-semibold text-slate-100">Phases</h2>
          <ul className="space-y-1">
            {PHASES.map((phase) => (
              <li key={phase.name} className="flex gap-2 text-[11px]">
                <span className={`w-[62px] shrink-0 ${phase.state === 'done' ? 'text-emerald-400' : 'text-amber-300'}`}>{phase.state}</span>
                <span>
                  <span className="text-slate-200">{phase.name}</span>
                  <span className="text-slate-500"> — {phase.body}</span>
                </span>
              </li>
            ))}
          </ul>
        </section>

        <section className="q-panel p-3 text-[11px] leading-relaxed text-slate-400">
          <h2 className="mb-1.5 text-[12px] font-semibold text-slate-100">Run it locally</h2>
          <pre className="q-mono overflow-x-auto rounded border border-[#252d3a] bg-[#0d1420] p-2 text-[10px] text-slate-400">{`cd web
npm install
cp .env.example .env        # JWT_SECRET is required
npm run db:migrate
npm run db:seed             # demo admin + feature flags
npm run dev                 # http://localhost:3000`}</pre>
          <p className="mt-1.5 text-slate-500">
            Production requires Postgres/Redis, provider keys and HTTPS. See <span className="q-mono">web/docs</span> in the
            repository for the deployment guide, environment matrix and production readiness checklist.
          </p>
        </section>

        <p className="text-[10px] text-slate-600">
          Analysis and simulation only. Signals are rule-based confluence scores — not calibrated probabilities —
          and nothing on this platform is investment advice.
        </p>
      </div>
    </main>
  );
}
