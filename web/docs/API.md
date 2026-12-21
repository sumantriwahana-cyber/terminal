# API reference

All endpoints live under `/api` and return a uniform envelope:

```json
{ "ok": true, "data": { } }
{ "ok": false, "error": { "code": "VALIDATION_ERROR", "message": "…", "details": [] } }
```

Authentication uses httpOnly cookies:

| Cookie | Purpose |
| --- | --- |
| `qat_at` | HS256 access token, 15 minutes |
| `qat_rt` | opaque refresh token, rotated on every refresh, 30 days |
| `qat_csrf` | readable double-submit token, must be echoed as `x-csrf-token` on mutations |

Rate limits are per IP and per account (see `src/lib/api/http.ts`). Validation errors
return HTTP 422 with per-field details. Unauthenticated requests return 401, missing
entitlements 403, unknown resources 404, provider failures 502/503.

## Health & platform

| Method | Path | Auth | Description |
| --- | --- | --- | --- |
| GET | `/api/health` | public | DB, provider chain, AI and MT5 probes with warnings |
| GET | `/api/mt5/status` | user | Gateway probe, execution mode, implemented/not-implemented matrix |

## Auth

| Method | Path | Body |
| --- | --- | --- |
| POST | `/api/auth/register` | `{ email, password, name }` |
| POST | `/api/auth/login` | `{ email, password }` → user + `csrfToken` |
| POST | `/api/auth/logout` | `{}` |
| POST | `/api/auth/refresh` | `{}` (rotates refresh token) |
| GET | `/api/auth/me` | session snapshot: user, plan, limits, flags, announcement |
| PATCH | `/api/auth/profile` | `{ name?, timezone?, locale? }` |
| POST | `/api/auth/change-password` | `{ currentPassword, newPassword }` (revokes sessions) |
| POST | `/api/auth/forgot-password` | `{ email }` — always the same response |
| POST | `/api/auth/reset-password` | `{ token, password }` |
| POST | `/api/auth/verify-email` | `{ token }` |
| GET | `/api/auth/sessions` | active devices |
| DELETE | `/api/auth/sessions` | revoke all other devices |
| DELETE | `/api/auth/sessions/[id]` | revoke one device |
| DELETE | `/api/auth/account` | purge account and cascade data |

## Market data

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/api/market/symbols?q=&assetClass=` | instrument search |
| GET | `/api/market/candles?symbol&timeframe&limit&fresh` | OHLCV + `status`/`source`/`warnings` |
| GET | `/api/market/quote?symbol` | bid/ask/last/spread/change |
| GET | `/api/market/quotes?symbols=A,B` | batch quotes |
| GET | `/api/market/overview` | curated multi-asset snapshot |
| GET | `/api/market/providers` | chain order, provider metadata, MT5 probe |

## Analysis

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/api/signals?symbol&timeframe&mtf=H1,H4,D1&minConfluence` | signal + context |
| GET/POST | `/api/scanner` | rule catalog / run scan |
| POST | `/api/ai/analyze` | `{ symbol, timeframe, provider }` |
| GET | `/api/ai/providers` | configured providers and default |
| GET | `/api/indicators` | registry metadata and parameter schemas |
| POST | `/api/indicators/compute` | server-side indicator values |
| POST | `/api/backtest` | `{ mode, symbol, timeframe, limit, config }` |

### Backtest request

```json
{
  "mode": "run",
  "symbol": "XAUUSD",
  "timeframe": "M15",
  "limit": 1500,
  "config": {
    "direction": "both",
    "entryMode": "all",
    "entryRules": [{ "type": "ema-cross-up" }, { "type": "rsi-above", "value": 52 }],
    "stopAtrMultiple": 1.8,
    "targetAtrMultiple": 3,
    "riskPercent": 1,
    "spreadPoints": 2,
    "commissionPerTrade": 0
  }
}
```

`mode` is `run`, `walk-forward` or `monte-carlo`. Walk-forward and Monte Carlo require
the Pro plan or above.

## Trading & workspace

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/api/paper/account` | balance, equity, free margin, stats |
| POST | `/api/paper/positions` | `{ symbol, direction, volume, stopLoss?, takeProfit? }` |
| POST | `/api/paper/positions/[id]` | `{ fraction }` close full or partial |
| POST | `/api/paper/orders` | pending order placement (validated, not filled) |
| GET | `/api/paper/history` | closed trades |
| GET/POST | `/api/watchlists` | list / create (`{ name }`) |
| POST | `/api/watchlists/[id]` | `{ action: "add"\|"remove", symbol }` |
| GET/POST | `/api/layouts` | list / save workspace layouts |
| PATCH/DELETE | `/api/layouts/[id]` | rename / delete a layout |
| GET/POST | `/api/drawings` | per symbol/timeframe drawing state |
| DELETE | `/api/drawings/[id]` | delete one drawing |
| GET/POST | `/api/alerts` | alert list / create |
| DELETE | `/api/alerts/[id]` | remove alert |
| GET | `/api/alerts/events` | evaluate due alerts + trigger history |
| GET/POST | `/api/journal` | trade journal entries |
| PATCH/DELETE | `/api/journal/[id]` | update / delete entry |

## Billing

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/api/billing/plans` | plans, limits, comparison matrix, provider presence |
| POST | `/api/billing/checkout` | returns `status: "not_available"` unless provider + flag enabled |
| POST | `/api/billing/webhook?provider=stripe\|xendit\|midtrans` | signature-verified plan activation |

Checkout in this build never simulates a successful payment. Only a verified webhook
(or an administrator) can change a plan, and every attempt is audited.

## Admin (role-gated)

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/api/admin/stats` | users, revenue, usage, platform, audit trail |
| GET | `/api/admin/users?q&plan&limit&offset` | user search |
| PATCH | `/api/admin/users/[id]` | `{ plan?, role?, banned?, banReason? }` |
| GET | `/api/admin/audit` | audit log |
| GET/PATCH | `/api/admin/flags` | feature flags |
| POST | `/api/admin/announcements` | publish announcement |
| GET | `/api/admin/payments` | payment history + provider booleans |

## Local helpers

`GET /api/dev/outbox` returns mail that could not be delivered (development only;
returns 404 when `NODE_ENV=production`). It exists so email verification can be tested
without an SMTP server and never exposes tokens in production.
