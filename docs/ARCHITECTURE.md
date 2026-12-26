# Architecture — QUANTUM AI Terminal Level 5

```
Browser (Next.js terminal, web/)
  │  same-origin /backend/* proxy (or NEXT_PUBLIC_API_URL)
  ▼
FastAPI (backend/api) ── Auth (JWT + rotating refresh, Argon2id, optional TOTP)
  │                     ├─ Broker accounts (tokens encrypted at rest, Fernet)
  │                     ├─ API Gateway layer: /api/v1/* REST + /ws WebSocket hub
  │                     ├─ AI: 6 engines → weighted confluence (closed candles)
  │                     ├─ Risk Engine (independent veto) → Execution service
  │                     │     (idempotency keys, timeout≠rejected, reconciliation)
  │                     └─ Automation loop (FULL_AUTO, per-symbol locks, signal dedup)
  ▼
BrokerAdapter interface (connect/status/account/quote/candles/positions/orders…)
  ├─ Mt5GatewayAdapter → backend/mt5_gateway REST (Python on Windows MT5 host)
  └─ EA Bridge commands → /api/v1/bridge/* polling → QuantumBridge.mq5 (CTrade)
  ▼
MetaTrader 5 terminal → Broker server (Headway/Exness/IC Markets/Pepperstone/XM/…)
```

Data flow for an order: UI/API → idempotency check → **risk engine** (connection,
data LIVE+fresh, spread cap, positions/Exposure/loss limits, SL vs stop/freeze level,
tick-value lot sizing normalized DOWN to volume step) → single broker submission →
broker-confirmed status (FILLED + retcode, REJECTED, or UNKNOWN on timeout) →
position re-sync from broker (broker is authoritative). WebSocket hub polls the
gateway and broadcasts account/position updates; unreachable broker ⇒
`connection_status=BROKER_UNAVAILABLE`, never invented ticks.

Simulation: `SimulatedAdapter` exists for tests/UI development only, always labeled
SIMULATED, refuses to fill without a caller-supplied quote, and is never wired to
REAL accounts.
