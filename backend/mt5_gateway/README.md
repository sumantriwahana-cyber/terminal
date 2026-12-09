# Quantum AI — MetaTrader 5 Python Gateway Adapter & WebSocket Streaming Server

A secure, production-ready Python 3.11+ gateway bridging **MetaTrader 5** (Windows IPC) and live market feeds to the **Quantum AI Live Trading Terminal** Android app over authenticated **REST (`/api/v1/*`)** and **WebSocket (`/ws/stream`)**.

## Key Capabilities

- **MetaTrader 5 SDK Integration (`mt5_adapter.py`)**:
  - Account overview, open positions, pending orders, OHLC history (`M1`–`MN1`), live ticks, market/limit/stop execution, SL/TP modification, and partial/full position closing.
  - Strict **DEMO vs LIVE** account trade-mode isolation: refuses `LIVE` orders on demo MT5 accounts and refuses `DEMO` requests on real-money accounts.
  - Confirmed broker execution only (`TRADE_RETCODE_DONE` / `TRADE_RETCODE_PLACED`).
- **Real-Time WebSocket Streaming (`ws_server.py`)**:
  - Unified HTTP/1.1 + RFC 6455 WebSocket server on one port (`/ws/stream`).
  - Supports `Authorization: Bearer <token>` upgrade header or first-frame JSON auth handshake (`{"type": "auth", "token": "..."}`).
  - Dynamic symbol/timeframe switching (`{"type": "subscribe", "symbol": "BTCUSDT", "timeframe": "M15"}`).
- **Automatic Reconnection & Heartbeat Monitoring**:
  - Background monitor verifies `terminal_info().connected` and auto-reconnects with exponential backoff (`2s..15s`).
  - WebSocket `PING`/`PONG` + JSON heartbeat frames track round-trip latency and drop stale connections automatically.
- **Market Data Validation (`validator.py`)**:
  - Rejects non-finite, zero/negative, or crossed Bid/Ask quotes (`ask < bid`).
  - Filters exact duplicate ticks, rejects out-of-order timestamps, guards against >15% single-tick spikes, and counts missing candle gaps.

## Running Locally

```bash
export MT5_GATEWAY_TOKEN="your-long-random-secret-token"
export MT5_HOST="127.0.0.1"
export MT5_PORT="8765"

# Optional on Windows when attaching to a specific MT5 terminal account:
# export MT5_ACCOUNT_LOGIN="12345678"
# export MT5_ACCOUNT_PASSWORD="your-mt5-password"
# export MT5_SERVER="Broker-Server"

python3 -m backend.mt5_gateway.server
```

## MCP Gateway (`POST /mcp`, `GET /mcp/sse`, and `stdio`)

The server exposes a Model Context Protocol (MCP) gateway for AI assistants (`initialize`, `tools/list`, `tools/call`, `resources/list`, `resources/read`, `prompts/list`, `prompts/get`) supporting all pairs including **`XAUUSD`** (Gold):

- **HTTP Streamable / SSE**: `POST http://127.0.0.1:8765/mcp` and `GET http://127.0.0.1:8765/mcp/sse` (with `Authorization: Bearer $MT5_GATEWAY_TOKEN`)
- **Stdio MCP Host Launch**:
  ```bash
  python3 -m backend.mcp_gateway --transport stdio
  ```
- **Execution Safety**: `submit_broker_order` and `close_broker_position` remain disabled by default (`MCP_ALLOW_ORDER_EXECUTION=false`) and always require `confirm_execution=true` plus a connected MT5 broker terminal.

> **Production Note**: Bind to `127.0.0.1` behind a TLS reverse proxy (Nginx, Caddy, or Cloudflare Tunnel) so clients connect exclusively via `https://` and `wss://`.
