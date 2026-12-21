# Architecture

QUANTUM AI TRADING TERMINAL is one Next.js deployment that serves both the React
terminal and a REST API built from App Router route handlers. There is no separate
API server to deploy: the same process renders pages and answers `/api/*`.

```
Browser (React 19 client components)
  │  fetch /api/*  (cookies: qat_at, qat_rt, qat_csrf)
  ▼
Next.js route handlers ──► auth guard (JWT + entitlements)
  │                    ├─► market service ──► provider chain (MT5 gateway → … → synthetic)
  │                    ├─► indicator registry (shared math core)
  │                    ├─► signal / scanner / backtest / paper engines
  │                    ├─► AI provider abstraction (deterministic fallback)
  │                    └─► SQL layer (node:sqlite dev · pg production)
  ▼
PostgreSQL / TimescaleDB (production)  ·  SQLite file (development, tests)
```

## Layers

| Layer | Path | Responsibility |
| --- | --- | --- |
| Pages | `src/app/(pages)` | Landing, auth, terminal, pricing, account, admin, status, docs |
| API | `src/app/api/**/route.ts` | REST endpoints, validation with zod, uniform envelope |
| HTTP helpers | `src/lib/api/http.ts` | `route()` wrapper, error mapping, rate limits, CSRF assertion |
| Auth | `src/lib/auth/*` | bcrypt hashing, HS256 access tokens, opaque refresh tokens, guards |
| Billing | `src/lib/billing/*` | Plan matrix, entitlements, feature checks |
| Market data | `src/lib/market/*` | Provider adapters, symbol catalog, caching, honest status labels |
| Indicators | `src/lib/indicators/*` | 71 registered indicator definitions on one math core |
| Analysis | `src/lib/analysis/*` | Market context shared by signals, AI and scanner |
| Signals | `src/lib/signals/engine.ts` | Ten weighted confluence factors, setup builder, expiry |
| Scanner | `src/lib/scanner/*` | Rule evaluation across symbols/timeframes |
| Backtest | `src/lib/backtest/engine.ts` | Event-driven simulator, walk-forward, Monte Carlo |
| Paper trading | `src/lib/paper/engine.ts` | Virtual account, margin, fills, SL/TP |
| AI | `src/lib/ai/*` | Provider abstraction + deterministic analyst |
| Alerts | `src/lib/alerts/engine.ts` | Server-side evaluation, trigger history, channels |
| DB | `src/lib/db/*` + `db/migrations` | Dialect-neutral client, migration runner |
| UI | `src/components/*` | Terminal shell, chart, panels, primitives |
| State | `src/stores/terminal.ts` | Persisted workspace state (zustand) |

## Data honesty model

Every market response carries `status`, `source` and `warnings`:

- `LIVE` — streaming/live provider (e.g. a reachable MT5 gateway)
- `DELAYED` — provider is live-ish but contractually delayed
- `HISTORICAL` — closed candles only
- `CACHED` — served from the short-lived cache
- `SIMULATED` — deterministic synthetic feed, never presented as market prices
- `UNAVAILABLE` — no provider could serve the request (HTTP 503 with reason)

The UI renders the label next to the chart, in the signal panel and in AI output.
When the active feed is not `LIVE`, a banner states that the analysis is not based on
live market prices.

## Signal engine

Components and weights: trend alignment 20, higher timeframe 14, Supertrend 12,
MACD 12, market structure 12, RSI 10, EMA slope 8, ADX 8, levels 8, volume 8.
The weighted score (−100…+100) maps to BUY/SELL above the configurable confluence
threshold; `confidence` describes factor agreement and is explicitly **not** a
probability of profit. Signals are computed from closed candles and expire after
12 bars.

## Backtest semantics

Entries are evaluated on closed bars and filled at the **next bar open** with spread
and slippage applied. Stop and target are both checked on the following bars; when a
single bar touches both, the stop is assumed first (conservative). Position size
derives from `riskPercent × equity / stopDistance`, so results include compounding.
Walk-forward splits history into segments, optimises stop/target in-sample and reports
out-of-sample performance; Monte Carlo resamples trade order to show outcome ranges.

## Deployment topology

| Mode | Database | Cache/limits | Notes |
| --- | --- | --- | --- |
| Local dev | SQLite file | in-memory | `npm run dev` |
| Preview / CI | SQLite file | in-memory | same code path |
| Production | PostgreSQL (+Timescale optional) | Redis recommended for shared limits | `docker-compose.yml`, `DATABASE_URL=postgresql://…` |

The SQL layer keeps one dialect-neutral schema and rewrites `?` placeholders to `$n`
for Postgres. In-memory rate limiting is process-local; use a single instance or add a
shared store (documented in `PRODUCTION_CHECKLIST.md`).
