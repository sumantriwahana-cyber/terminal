# API Reference (base: /api/v1, auth: Bearer JWT except /auth/* and /bridge/* token)

Auth: `POST /auth/register|login|refresh|logout`, `GET /auth/me`
Accounts: `GET/POST /accounts`, `GET/PATCH /accounts/{id}`, `POST /accounts/{id}/connect|disconnect`,
`GET /accounts/{id}/status`, `GET/POST /accounts/{id}/symbol-mappings` (canonical→broker symbol)
Market: `GET /market/symbols`, `GET /market/quote/{symbol}`, `GET /market/candles/{symbol}`
(timeframes M1…MN1), `GET /market/indicators/{symbol}`, `GET /market/specification/{symbol}`
— all take `?account_id=`. Quotes/candles are broker-sourced; unreachable broker ⇒ 503, never fake data.
Trading: `POST /trading/orders` (body requires `idempotency_key`; `volume: 0` = risk-sized),
`POST /trading/orders/pending`, `GET /trading/orders`,
`POST /trading/orders/{id}/modify|cancel` (cancel may return 501 NOT IMPLEMENTED on REST gateway),
`GET /trading/positions` (re-synced from broker), `POST /trading/positions/{id}/close|partial-close|modify`,
`POST /trading/positions/close-all` (requires `{account_id, confirm: true}` — selected account only)
Risk: `GET/PUT /risk/settings?account_id=`, `GET /risk/status`, `GET /risk/events`, `POST /risk/lot-calculation`
AI: `GET /ai/engines`, `GET /ai/analysis?account_id=&symbol=&timeframe=` (closed candles),
`GET /ai/signals`, `POST /ai/strategies/activate|deactivate` (weights normalized)
Automation: `POST /automation/start|stop|pause|resume|emergency-stop`, `GET /automation/status`
Analytics: `GET /analytics/performance|equity|drawdown` (closed deals / equity snapshots)
Backtest: `POST /backtest/run` (candles in body or via connected account), `GET /backtest/runs`
Alerts: `GET /alerts`, `POST /alerts`, `POST /alerts/{id}/read`
Bridge (EA, `X-Bridge-Token`): `POST/GET /bridge/telemetry`, `GET /bridge/commands`, `POST /bridge/results`
WebSocket: `GET /ws?token=<jwt>` — channels: account_updates, market_ticks, positions_updates,
order_updates, execution_events, ai_signals, risk_events, alerts, connection_status.
Send `{action:"subscribe_tick", account_id, symbol}` for an on-demand broker quote.

Order status lifecycle: CREATED → VALIDATED → SUBMITTED → FILLED (broker deal confirmed) |
REJECTED (risk veto or broker retcode) | UNKNOWN (timeout — reconcile, never blind-resubmit).
