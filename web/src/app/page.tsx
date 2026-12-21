import Link from 'next/link';

export const metadata = {
  title: 'Quantum AI Trading Terminal',
  description:
    'A modular, provider-agnostic trading terminal: charting engine, indicator registry with MT5 parity, confluence signal engine, scanner, strategy tester, paper trading and an admin console.',
};

const PILLARS = [
  {
    title: 'Chart engine',
    body: 'TradingView Lightweight Charts with 9 implemented chart types, a drawing layer with 12 tools, pane-based indicators and multi-chart layout persistence.',
  },
  {
    title: 'Indicator registry',
    body: 'Trend, momentum, volatility, volume and Smart-Money modules computed on the server — SuperTrend, Ichimoku, ADX, Bollinger, Keltner, volume profile, CVD, BOS/CHoCH and candle patterns.',
  },
  {
    title: 'Confluence signals',
    body: 'Ten weighted factors produce BUY / SELL / HOLD with entry, stop, TP1–TP3, R:R and a written explanation. Confidence is a confluence score, never a win probability.',
  },
  {
    title: 'Honest data labels',
    body: 'Every response carries LIVE, DELAYED, HISTORICAL, CACHED, SIMULATED or UNAVAILABLE plus the provider name. Synthetic series can never masquerade as live.',
  },
  {
    title: 'Server-side entitlements',
    body: 'FREE, BASIC, PRO, PREMIUM and ADMIN plans enforced in the API, not just hidden in the UI. Subscriptions activate only through a verified provider webhook.',
  },
  {
    title: 'Risk-first execution',
    body: 'Paper trading with margin and volume validation is live; MT5 order execution stays disabled until a user explicitly authorises it in Demo mode.',
  },
];

const HONEST = [
  ['Charting & drawing engine', 'implemented'],
  ['Indicator registry (server compute)', 'implemented'],
  ['Signal engine + scanner', 'implemented'],
  ['Strategy tester, walk-forward, Monte Carlo', 'implemented'],
  ['Paper trading (virtual balance)', 'implemented'],
  ['Membership + entitlements, admin RBAC', 'implemented'],
  ['AI market analysis (deterministic + LLM adapters)', 'implemented'],
  ['Payment checkout session creation', 'not implemented — webhooks only'],
  ['Custom indicator formula builder', 'not implemented'],
  ['News feed', 'not implemented'],
  ['Email / Telegram / WhatsApp alert delivery', 'not implemented'],
  ['MT5 live order execution', 'disabled by default'],
];

export default function LandingPage() {
  return (
    <main className="min-h-[100dvh] bg-[#0b0e14] text-slate-300">
      <header className="mx-auto flex max-w-6xl items-center justify-between px-5 py-4">
        <div className="flex items-center gap-2">
          <span className="inline-block h-2 w-2 rounded-full bg-cyan-400" />
          <span className="text-[12px] font-semibold uppercase tracking-[0.28em] text-slate-200">Quantum</span>
        </div>
        <nav className="flex items-center gap-3 text-[11.5px]">
          <Link href="/pricing" className="hover:text-cyan-300">Pricing</Link>
          <Link href="/status" className="hover:text-cyan-300">Status</Link>
          <Link href="/docs" className="hidden hover:text-cyan-300 sm:inline">Docs</Link>
          <Link href="/login" className="q-btn px-2.5 py-1">Sign in</Link>
          <Link href="/register" className="q-btn q-btn-primary px-2.5 py-1">Open terminal</Link>
        </nav>
      </header>

      <section className="mx-auto max-w-6xl px-5 pb-10 pt-10 sm:pt-16">
        <p className="text-[10px] uppercase tracking-[0.32em] text-cyan-400/80">AI Trading Terminal</p>
        <h1 className="mt-3 max-w-3xl text-3xl font-semibold leading-tight text-slate-100 sm:text-4xl">
          One workspace for charting, confluence analysis and disciplined execution.
        </h1>
        <p className="mt-3 max-w-2xl text-[13px] leading-relaxed text-slate-400">
          Multi-asset charts from 1 second to monthly, an indicator registry with MT5 equivalents, a rule-based
          signal engine that explains itself, a resampling strategy tester, paper trading and an admin console —
          built on Next.js route handlers, a SQL database and provider adapters that report their own data status.
        </p>
        <div className="mt-5 flex flex-wrap items-center gap-2">
          <Link href="/register" className="q-btn q-btn-primary px-3 py-1.5">Create free account</Link>
          <Link href="/terminal" className="q-btn px-3 py-1.5">Open terminal</Link>
          <span className="text-[10.5px] text-slate-500">No card required · analysis only, not investment advice</span>
        </div>

        <div className="mt-8 grid gap-2 sm:grid-cols-3">
          {[
            ['Multi-asset', 'Forex · metals · indices · crypto · stocks · commodities'],
            ['Timeframes', '1s → MN1, provider-aware with honest fallback labels'],
            ['Math engine', 'Shared indicator core used by chart, signal, scanner and backtest'],
          ].map(([title, body]) => (
            <div key={title} className="q-panel p-3">
              <p className="text-[11px] font-medium text-slate-200">{title}</p>
              <p className="mt-1 text-[10.5px] leading-relaxed text-slate-500">{body}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-5 pb-10">
        <h2 className="mb-3 text-[11px] uppercase tracking-[0.22em] text-slate-500">What the platform does</h2>
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {PILLARS.map((pillar) => (
            <article key={pillar.title} className="q-panel p-3">
              <h3 className="text-[12px] font-semibold text-slate-200">{pillar.title}</h3>
              <p className="mt-1.5 text-[11px] leading-relaxed text-slate-500">{pillar.body}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-5 pb-12">
        <div className="q-panel p-4">
          <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
            <div>
              <h2 className="text-[13px] font-semibold text-slate-100">Implementation status</h2>
              <p className="text-[10.5px] text-slate-500">Published on purpose: what exists, what does not, in this build.</p>
            </div>
            <Link href="/status" className="text-[10.5px] text-cyan-300 hover:underline">Full status page →</Link>
          </div>
          <ul className="grid gap-x-6 gap-y-1 sm:grid-cols-2">
            {HONEST.map(([feature, state]) => (
              <li key={feature} className="flex items-center justify-between gap-2 border-b border-[#1b2230] py-1 text-[11px]">
                <span className="text-slate-400">{feature}</span>
                <span className={state === 'implemented' ? 'text-emerald-400' : 'text-amber-300'}>{state}</span>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <footer className="border-t border-[#1b2230] px-5 py-6">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2 text-[10.5px] text-slate-600">
          <span>Quantum AI Trading Terminal · analysis and simulation platform</span>
          <span>Trading involves substantial risk. Nothing here is financial advice or a performance guarantee.</span>
        </div>
      </footer>
    </main>
  );
}
