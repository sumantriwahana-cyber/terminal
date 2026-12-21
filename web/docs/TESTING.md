# Testing

## Commands

```bash
npm run typecheck   # strict TypeScript, zero errors expected
npm test            # Vitest, 20 assertions across 6 suites
npm run test:db     # SQLite schema + query integration checks
npm run build       # production build (also type-checks pages)
```

## What is covered

| Suite | File | Verifies |
| --- | --- | --- |
| Chart transforms | `tests/transforms.test.ts` | Heikin Ashi invariants, Renko box size, range bars, line break ordering, identity fallback |
| Indicator registry | `tests/indicators.test.ts` | unique ids, catalogue size, MT5 parity mapping, all indicators compute on 400 bars, series length alignment, RSI bounds |
| Signal engine | `tests/signals.test.ts` | symmetric thresholds, bounded confidence, setup/R:R presence, disclaimer wording, expiry ordering |
| Backtest engine | `tests/backtest.test.ts` | metric/trade consistency, zero-rule warning, transaction costs never help |
| Entitlements | `tests/billing.test.ts` | premium gating, monotonic limits, unknown plan fallback |
| Auth crypto | `tests/crypto.test.ts` | salted password hashing, verification, opaque token digests |
| Database | `tests/db.integration.ts` | migrations idempotent, CRUD round-trip, unique constraint, expected tables |

## Why the database test is separate

Node's `node:sqlite` is an experimental builtin and Vite's transform pipeline cannot
resolve it, so the DB integration checks run through `tsx` instead of Vitest. They
exercise the same SQL layer production uses over PostgreSQL (`?` → `$n` translation).

## API smoke test

With the dev server running:

```bash
# health
curl -s localhost:3000/api/health | jq '.data.status, .data.database.ok'

# login (store cookies, capture CSRF)
curl -s -c jar.txt -X POST localhost:3000/api/auth/login \
  -H 'content-type: application/json' \
  -d '{"email":"admin@quantum.local","password":"ChangeMe!Quantum2026"}' | jq

CSRF=$(awk '/qat_csrf/{print $7}' jar.txt)

# candles, signal, scanner
curl -s -b jar.txt 'localhost:3000/api/market/candles?symbol=XAUUSD&timeframe=M15&limit=100' | jq '.data.status'
curl -s -b jar.txt 'localhost:3000/api/signals?symbol=XAUUSD&timeframe=M15' | jq '.data.signal.action'
curl -s -b jar.txt -X POST localhost:3000/api/scanner \
  -H "content-type: application/json" -H "x-csrf-token: $CSRF" \
  -d '{"symbols":["XAUUSD","EURUSD"],"timeframes":["M15"],"rules":["ema-cross"]}' | jq '.data.matched'

# paper trading + journal
curl -s -b jar.txt -X POST localhost:3000/api/paper/positions \
  -H "content-type: application/json" -H "x-csrf-token: $CSRF" \
  -d '{"symbol":"XAUUSD","direction":"buy","volume":0.1}' | jq '.data.position.id'
curl -s -b jar.txt -X POST localhost:3000/api/journal \
  -H "content-type: application/json" -H "x-csrf-token: $CSRF" \
  -d '{"symbol":"XAUUSD","direction":"long","setup":"BOS retest","pnl":100,"riskAmount":50}' | jq '.data.entry.r_multiple'
```

Expected: every call returns `ok:true` (or an explicit, documented error such as the
checkout `not_available` gate) and never fabricated prices, signals or payment states.

## Manual UI checklist

- `/terminal`: change symbol, timeframe, chart type; add an indicator and a drawing;
  resize the sidebar and bottom panel; reload and confirm persistence.
- `/terminal` right sidebar: watchlist add/remove, scanner run, signal recompute.
- Bottom panel: strategy tester run, paper position open/close, journal entry, console.
- `/account`: rename profile, revoke sessions, change password (forces re-login).
- `/admin`: stats, plan change, ban/unban, flag toggle (audited), audit view.
- Mobile width: sidebar and bottom panel can be hidden; the chart remains primary.
