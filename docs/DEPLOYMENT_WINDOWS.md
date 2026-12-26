# Windows VPS — MT5 host

1. Install MetaTrader 5, log in to the broker account (demo first). Confirm
   *Algo Trading* is enabled and the account mode (demo/real) matches expectations.
2. Option A — Python gateway (primary, tested): install Python 3.11+ on the Windows host,
   copy `backend/mt5_gateway/`, `pip install MetaTrader5` (optional pkg; without a local
   terminal it runs in analysis/upstream mode and execution stays blocked — by design),
   set `MT5_GATEWAY_TOKEN`, run:
   `python -m backend.mt5_gateway.server` (see `backend/mt5_gateway/README.md`).
   Open only over VPN/private network — never expose unauthenticated, and put TLS in front.
3. Option B — EA bridge: copy `mt5_ea/QuantumBridge.mq5` to `MQL5/Experts/`, compile in
   MetaEditor, allow WebRequest for your backend bridge URL
   (Tools → Options → Expert Advisors), attach to any chart, set `InpBackendUrl` +
   `InpBridgeToken` (= backend `BRIDGE_TOKEN`), enable Algo Trading.
4. Verify on DEMO: telemetry reaches backend (`GET /api/v1/bridge/telemetry`),
   a market order returns retcode 10009, SL/TP modify + close confirm.

Notes: MT5 desktop must run Windows; do not try to replace it with Linux Docker.
Keep the VPS patched, RDP behind strong passwords/2FA, gateway token rotated periodically.
