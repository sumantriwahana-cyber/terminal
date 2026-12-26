# QUANTUM AI BROKER TRADING TERMINAL — LEVEL 5

**One Terminal. Multiple Brokers. Intelligent Trading.**

Professional multi-broker web trading platform: Next.js terminal + FastAPI backend +
real MT5 connectivity (Python gateway on the Windows MT5 host and/or the MQL5 EA bridge),
6 AI strategy engines, an independent risk engine with veto over all execution,
autonomous trading with explicit activation, analytics from closed broker deals,
and backtesting with modeled costs.

## Honest status (no fake live data — ever)

| Area | Status |
|---|---|
| Web terminal (login, accounts, chart, manual trade, positions, AI, risk, automation, analytics) | IMPLEMENTED — `web/` (Next.js 14, TypeScript strict, Tailwind) |
| FastAPI backend (auth/JWT/2FA-ready, REST + WebSocket, PostgreSQL/SQLite, Alembic) | IMPLEMENTED — `backend/api/` |
| MT5 Python gateway (REST/WS/MCP, broker-confirmed execution) | IMPLEMENTED (pre-existing) — `backend/mt5_gateway/` |
| MQL5 EA Bridge (`QuantumBridge.mq5` + `/api/v1/bridge/*` polling endpoints) | IMPLEMENTED — `mt5_ea/`, needs compile on Windows MT5 + WebRequest allow-list |
| 6 strategy engines + weighted confluence (closed candles, no look-ahead) | IMPLEMENTED — `backend/api/app/services/strategies.py` |
| Independent risk engine (lot sizing by tick value/step, hard gates) | IMPLEMENTED — `services/risk_engine.py` |
| Idempotent orders + UNKNOWN/timeout reconciliation | IMPLEMENTED — `services/execution.py` |
| Automation (FULL_AUTO explicit, per-signal deduplication, locks) | IMPLEMENTED — `services/automation.py` |
| Analytics (closed deals only) + Backtesting (spread/commission/slippage modeled) | IMPLEMENTED |
| Pending-order cancel on MT5 gateway REST path | NOT IMPLEMENTED on gateway yet (EA bridge path implements OrderDelete); API returns 501 — never faked |
| Live prices/orders without a connected MT5 terminal | NOT CONNECTED — UI/backend say so explicitly; SIMULATED adapter is labeled and test-only |
| Email/Telegram alerts, mobile push | NOT IMPLEMENTED (in-app alerts table + basic CRUD implemented) |
| FIX/native broker APIs (non-MT5) | NOT IMPLEMENTED — adapter interface ready (`BrokerAdapter`) |

## Quick start (dev)

```bash
# Backend API (SQLite for dev)
cd backend/api && pip install -r requirements-dev.txt
cp ../../.env.example .env   # adjust SECRET_KEY etc.
python -m uvicorn app.main:app --host 0.0.0.0 --port 8000

# Frontend (proxies /backend -> http://127.0.0.1:8000)
cd web && npm install && npm run dev   # http://localhost:3000
```

## Production topology

- **Windows VPS**: MetaTrader 5 terminal + broker login. Run `backend/mt5_gateway`
  (Python 3.11+, works without the `MetaTrader5` pkg in analysis mode; install it for trading)
  and/or attach `mt5_ea/QuantumBridge.mq5` to a chart.
- **Linux VPS**: `docker compose up -d` (web + api + PostgreSQL + Redis; optional nginx TLS profile).
- The browser only talks to the web/API origin. Broker credentials never live in the browser;
  gateway tokens are encrypted at rest (Fernet) and never returned by the API.

## Tests

```bash
cd backend/api && python -m pytest tests/ -q        # 15 tests: engines, risk, backtest, API
python -m unittest backend.mt5_gateway.tests.test_gateway   # pre-existing gateway suite (7 tests)
cd web && npx tsc --noEmit && npm run build
```

Backtest results and AI signal scores are **not** profit probabilities or guarantees.
Before any REAL-account use: prove the full acceptance list in `docs/USER_MANUAL.md`
on a broker **demo** account first (connect → quote → candles → buy/sell → SL/TP modify →
partial/full close → cancel pending → emergency stop → reconnect without duplicates).

Docs: `docs/ARCHITECTURE.md` · `docs/DEPLOYMENT_WINDOWS.md` · `docs/DEPLOYMENT_LINUX.md` ·
`docs/API.md` · `docs/SECURITY.md` · `docs/USER_MANUAL.md` · `docs/TROUBLESHOOTING.md`
