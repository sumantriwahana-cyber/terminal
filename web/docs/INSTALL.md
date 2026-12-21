# Install & run

## Requirements

- Node.js 22.5+ (uses the built-in `node:sqlite` for local development)
- npm 10+
- Optional: Docker + Docker Compose (production-like stack with PostgreSQL)
- Optional: a reachable MT5 gateway (`../backend/mt5_gateway`) for broker data

## Local quick start

```bash
cd web
npm install
cp .env.example .env          # then set AUTH_SECRET
npm run db:migrate            # creates the schema
npm run db:seed               # feature flags + first super admin
npm run dev                   # http://localhost:3000
```

`AUTH_SECRET` is required and must be at least 32 characters:

```bash
openssl rand -base64 48
```

The seed prints the administrator email and warns you to change the default password:

```
SEED_ADMIN_EMAIL=admin@quantum.local
SEED_ADMIN_PASSWORD=ChangeMe!Quantum2026   # change immediately after first login
```

Open `/register` for a member account, `/terminal` for the workspace, `/admin` for the
console, `/status` for the honesty matrix.

## Environment variables

Copy `.env.example`. Groups and consequences:

| Variable | Required | Effect when missing |
| --- | --- | --- |
| `AUTH_SECRET` | yes | Auth routes refuse to issue sessions |
| `DATABASE_URL` | no | defaults to `file:./data/quantum.db` |
| `APP_URL` | recommended | used in verification/reset links |
| `COOKIE_SECURE` | production | set `true` behind HTTPS |
| `MARKET_DATA_PROVIDERS` | no | defaults to `synthetic` (SIMULATED label) |
| `TWELVEDATA_API_KEY` / `FINNHUB_API_KEY` / `POLYGON_API_KEY` / `ALPHAVANTAGE_API_KEY` | no | provider skipped in the chain |
| `MT5_GATEWAY_URL` / `MT5_GATEWAY_TOKEN` | no | MT5 provider skipped, status reports offline |
| `OPENAI_API_KEY` / `ANTHROPIC_API_KEY` / `GEMINI_API_KEY` / `LOCAL_LLM_*` | no | LLM providers report "no key"; deterministic engine still works |
| `SMTP_*` | no | mail goes to the dev outbox instead of an inbox |
| `MIDTRANS_*` / `XENDIT_*` / `STRIPE_*` | no | checkout returns `not_available` |
| `TELEGRAM_BOT_TOKEN` / `WEBHOOK_SIGNING_SECRET` | no | alert channels report their real state |
| `SEED_ADMIN_EMAIL` / `SEED_ADMIN_PASSWORD` | no | seed defaults are used |

Provider keys are read **only** on the server. Nothing in the browser bundle reads them.

## Scripts

| Script | Purpose |
| --- | --- |
| `npm run dev` | development server on `0.0.0.0:3000` |
| `npm run build` / `npm start` | production build and server |
| `npm run typecheck` | `tsc --noEmit` |
| `npm test` | Vitest suites (pure logic) |
| `npm run test:db` | SQLite schema/query integration checks |
| `npm run db:migrate` | apply migrations (idempotent) |
| `npm run db:reset` | drop and re-apply the schema |
| `npm run db:seed` | flags, announcement, super admin |

## First-run checklist

1. `/api/health` returns `{"ok":true}` and reports the database as `ok`.
2. `/login` works with the seeded administrator, and `/account` lists the session.
3. `/terminal` renders candles with a visible data-status badge.
4. `/status` shows the provider chain state and MT5 execution mode.
5. `POST /api/backtest` with the default config returns trades or an explicit warning.
