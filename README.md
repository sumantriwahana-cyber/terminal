# QUANTUM AI TRADING TERMINAL

A multi-surface trading research platform: a professional web terminal, a Python
MetaTrader 5 gateway, and the original Android client.

| Part | Path | Stack | State |
| --- | --- | --- | --- |
| Web terminal + API | `web/` | Next.js 15, React 19, TypeScript, Tailwind v4, lightweight-charts v5, SQL (SQLite/Postgres) | runnable |
| MT5 gateway | `backend/mt5_gateway/` | Python 3.11 asyncio | market data + status |
| MCP gateway | `backend/mcp_gateway/` | Python | auxiliary |
| Android client | `app/` | Kotlin, Jetpack Compose | earlier surface |
| Firebase rules | `firestore.rules` | Firestore security rules | legacy data plane |

## What the web terminal does

- **Charts** — candles, bars, line, area, baseline, Heikin Ashi, Renko, range bars and
  line break; 12 drawing tools; pane-based indicators; resizable panels.
- **Indicators** — 71 indicator definitions on one math core (trend, momentum, volatility,
  volume incl. volume profile/CVD, pivots, Fibonacci, liquidity zones, candle patterns,
  BOS/CHoCH) with MT5 equivalences.
- **Signals** — ten weighted confluence factors produce BUY/SELL/HOLD with entry, stop,
  TP1–TP3, R:R and a written explanation. Confidence describes agreement, never a
  probability of profit.
- **Scanner** — rule-based multi-symbol, multi-timeframe scans.
- **AI analysis** — deterministic engine plus optional LLM adapters; server-side keys,
  every answer labelled with its data status.
- **Strategy tester** — event-driven simulation with costs, full metrics, walk-forward
  and Monte Carlo (Pro+).
- **Paper trading** — virtual balance, margin, volume and SL/TP validation.
- **Members** — FREE/BASIC/PRO/PREMIUM/ADMIN with entitlements enforced in the API.
- **Admin console** — users, plans, bans, flags, audit trail, announcements, payments.
- **Honesty** — data status labels (LIVE/DELAYED/HISTORICAL/CACHED/SIMULATED/UNAVAILABLE)
  and a public `/status` page listing what is implemented and what is not.

## Quick start

```bash
cd web
npm install
cp .env.example .env      # set AUTH_SECRET
npm run db:migrate
npm run db:seed
npm run dev               # http://localhost:3000
```

Seeded administrator: `admin@quantum.local` / `ChangeMe!Quantum2026`
(change it on first login). New accounts start on the FREE plan.

## Verify

```bash
cd web
npm run typecheck
npm test
npm run test:db
npm run build
```

## Documentation

- `web/docs/ARCHITECTURE.md` — layers, data honesty model, engine semantics
- `web/docs/API.md` — endpoint reference with request bodies
- `web/docs/INSTALL.md` — environment matrix and first-run checks
- `web/docs/TESTING.md` — automated suites and API smoke script
- `web/docs/DEPLOYMENT.md` — Docker Compose, VPS, Nginx, MT5 gateway
- `web/docs/PRODUCTION_CHECKLIST.md` — blocking items before real users
- `web/docs/IMPLEMENTATION_STATUS.md` — what exists / what does not

## Risk notice

This platform provides analysis and simulation. It is not investment advice, it makes
no performance promises, and live MT5 routing is disabled by default.
