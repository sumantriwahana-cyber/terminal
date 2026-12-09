from __future__ import annotations

import asyncio
import json
import logging
import signal
import sys
from typing import Any
from urllib.parse import parse_qs, urlsplit

from .config import GatewayConfig, sanitize_symbol, sanitize_timeframe, sanitize_ticket
from .mcp_gateway import McpGatewayHandler
from .mt5_adapter import Mt5GatewayAdapter, Mt5GatewayError
from .ws_server import WebSocketStreamHub


logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
)
logger = logging.getLogger("mt5_gateway.server")

MAX_HTTP_BODY_BYTES = 65_536  # 64 KB limit


class Mt5GatewayServer:
    """
    Unified Async HTTP/1.1 REST + WebSocket Streaming Server for MetaTrader 5.
    Compatible with Quantum AI Android Terminal (Mt5GatewayBrokerAdapter + MarketDataManager).
    """

    def __init__(self, config: GatewayConfig, adapter: Mt5GatewayAdapter | None = None) -> None:
        self.config = config
        self.adapter = adapter or Mt5GatewayAdapter(config=config)
        self.ws_hub = WebSocketStreamHub(config=config, adapter=self.adapter)
        self.mcp_handler = McpGatewayHandler(config=config, adapter=self.adapter)
        self._server: asyncio.AbstractServer | None = None
        self.bound_port: int = config.port

    async def start(self) -> int:
        if not self.config.gateway_token:
            logger.warning(
                "MT5_GATEWAY_TOKEN is not configured; authenticated REST/WS endpoints will fail closed until set."
            )
        self.ws_hub.start()
        self._server = await asyncio.start_server(
            self._handle_connection,
            host=self.config.host,
            port=self.config.port,
        )
        sockets = self._server.sockets
        if sockets:
            self.bound_port = sockets[0].getsockname()[1]
        logger.info("MT5 Gateway HTTP + WebSocket Server listening on %s:%d", self.config.host, self.bound_port)
        return self.bound_port

    async def stop(self) -> None:
        await self.ws_hub.stop()
        if self._server is not None:
            self._server.close()
            await self._server.wait_closed()
            self._server = None
        self.adapter.disconnect()

    async def serve_forever(self) -> None:
        await self.start()
        assert self._server is not None
        async with self._server:
            await self._server.serve_forever()

    async def _handle_connection(self, reader: asyncio.StreamReader, writer: asyncio.StreamWriter) -> None:
        try:
            raw_head = await asyncio.wait_for(reader.readuntil(b"\r\n\r\n"), timeout=10.0)
        except Exception:
            writer.close()
            return

        head_text = raw_head.decode("utf-8", errors="replace")
        lines = head_text.split("\r\n")
        if not lines or len(lines[0].split(" ")) < 2:
            await self._send_http_json(writer, 400, {"error": "Malformed HTTP request line"})
            writer.close()
            return

        request_parts = lines[0].split(" ")
        method = request_parts[0].upper()
        raw_target = request_parts[1]
        parsed_url = urlsplit(raw_target)
        path = parsed_url.path
        query = {k: v[0] for k, v in parse_qs(parsed_url.query).items() if v}

        headers: dict[str, str] = {}
        for line in lines[1:]:
            if ":" in line:
                k, v = line.split(":", 1)
                headers[k.strip().lower()] = v.strip()

        # Check WebSocket upgrade
        if method == "GET" and path == "/ws/stream" and headers.get("upgrade", "").lower() == "websocket":
            await self.ws_hub.handle_websocket_upgrade(reader, writer, headers, query)
            return

        # Check MCP Server-Sent Events stream (authenticated)
        if method == "GET" and path == "/mcp/sse":
            await self._handle_mcp_sse(writer, headers)
            return

        # Standard HTTP request body
        content_length = 0
        if "content-length" in headers:
            try:
                content_length = int(headers["content-length"])
            except ValueError:
                await self._send_http_json(writer, 400, {"error": "Invalid Content-Length"})
                writer.close()
                return
            if content_length < 0 or content_length > MAX_HTTP_BODY_BYTES:
                await self._send_http_json(writer, 413, {"error": "Payload too large"})
                writer.close()
                return

        body_bytes = await reader.readexactly(content_length) if content_length > 0 else b""

        try:
            status, payload = await self._dispatch_http(method, path, query, headers, body_bytes)
        except Mt5GatewayError as exc:
            status, payload = exc.status_code, {"error": str(exc), "code": exc.code}
        except ValueError as exc:
            status, payload = 400, {"error": str(exc), "code": "INVALID_INPUT"}
        except Exception as exc:
            logger.exception("Unhandled HTTP error on %s %s", method, path)
            status, payload = 500, {"error": "Internal gateway error"}

        origin = headers.get("origin")
        cors_origin = origin if (origin and self.config.is_origin_allowed(origin)) else None
        await self._send_http_json(writer, status, payload, cors_origin=cors_origin)
        try:
            writer.close()
            await writer.wait_closed()
        except Exception:
            pass

    async def _dispatch_http(
        self,
        method: str,
        path: str,
        query: dict[str, str],
        headers: dict[str, str],
        body_bytes: bytes,
    ) -> tuple[int, Any]:
        if method == "OPTIONS":
            origin = headers.get("origin")
            if not self.config.is_origin_allowed(origin):
                return 403, {"error": "Origin forbidden"}
            return 204, {}

        if method == "GET" and path == "/health":
            return 200, {
                "status": "ok",
                "auth_configured": bool(self.config.gateway_token),
                "mt5_sdk_available": self.adapter.sdk_available,
                "mcp_enabled": True,
            }

        # Fail-closed Bearer token enforcement for all /api/v1/* and /mcp endpoints
        if not self.config.gateway_token:
            return 503, {"error": "MT5_GATEWAY_TOKEN is not configured on gateway", "code": "AUTH_NOT_CONFIGURED"}

        auth_header = headers.get("authorization", "")
        token = auth_header[7:].strip() if auth_header.lower().startswith("bearer ") else ""
        if not self.config.verify_bearer_token(token):
            return 401, {"error": "Unauthorized", "code": "INVALID_TOKEN"}

        origin = headers.get("origin")
        if origin and not self.config.is_origin_allowed(origin):
            return 403, {"error": "CORS origin rejected", "code": "ORIGIN_FORBIDDEN"}

        # MCP Streamable HTTP JSON-RPC 2.0 endpoint
        if method == "POST" and path == "/mcp":
            try:
                decoded = json.loads(body_bytes.decode("utf-8")) if body_bytes else None
            except Exception:
                return 200, McpGatewayHandler._error_response(None, -32700, "Parse error")
            if isinstance(decoded, list):
                responses = []
                for item in decoded:
                    res = await self.mcp_handler.handle_jsonrpc(item)
                    if res is not None:
                        responses.append(res)
                return (202, {}) if not responses else (200, responses)
            res = await self.mcp_handler.handle_jsonrpc(decoded)
            return (202, {}) if res is None else (200, res)

        body: dict[str, Any] = {}
        if body_bytes:
            try:
                decoded = json.loads(body_bytes.decode("utf-8"))
                if not isinstance(decoded, dict):
                    return 400, {"error": "JSON body must be an object"}
                body = decoded
            except Exception:
                return 400, {"error": "Invalid JSON body"}

        if method == "POST" and path == "/api/v1/connect":
            login = str(body.get("login", ""))
            mode = str(body.get("mode", "DEMO"))
            info = await asyncio.to_thread(self.adapter.connect, login, mode)
            return 200, info

        if method == "POST" and path == "/api/v1/disconnect":
            await asyncio.to_thread(self.adapter.disconnect)
            return 200, {"connected": False}

        if method == "GET" and path == "/api/v1/status":
            return 200, {
                "health": self.adapter.get_health_snapshot().to_dict(),
                "validation": self.adapter.validator.telemetry.to_dict(),
            }

        if method == "GET" and path == "/api/v1/account":
            info = await asyncio.to_thread(self.adapter.get_account_info)
            return 200, info

        if method == "GET" and path == "/api/v1/tick":
            sym = sanitize_symbol(query.get("symbol", "BTCUSDT"))
            tick = await asyncio.to_thread(self.adapter.get_tick, sym)
            return 200, tick.to_dict()

        if method == "GET" and path == "/api/v1/candles":
            sym = sanitize_symbol(query.get("symbol", "BTCUSDT"))
            tf = sanitize_timeframe(query.get("timeframe", "M15"))
            limit = int(query.get("limit", "200"))
            candles_res = await asyncio.to_thread(self.adapter.get_candles, sym, tf, limit)
            # Android Mt5GatewayBrokerAdapter/MarketDataManager accepts raw JSONArray of candles on /api/v1/candles
            return 200, candles_res["candles"]

        if method == "GET" and path == "/api/v1/positions":
            positions = await asyncio.to_thread(self.adapter.get_positions)
            return 200, positions

        if method == "GET" and path == "/api/v1/orders":
            orders = await asyncio.to_thread(self.adapter.get_pending_orders)
            return 200, orders

        if method == "POST" and path == "/api/v1/orders":
            res = await asyncio.to_thread(
                self.adapter.submit_order,
                str(body.get("symbol", "")),
                str(body.get("side", "")),
                str(body.get("order_type", "MARKET")),
                float(body.get("volume", 0.0)),
                float(body["price"]) if body.get("price") is not None else None,
                float(body.get("sl", 0.0)),
                float(body.get("tp", 0.0)),
                str(body.get("client_order_id", "")),
            )
            return 200, res

        if path.startswith("/api/v1/positions/"):
            suffix = path[len("/api/v1/positions/") :]
            if method == "POST" and suffix.endswith("/close"):
                ticket = sanitize_ticket(suffix[: -len("/close")])
                fraction = float(body.get("fraction", 1.0))
                reason = str(body.get("reason", "MANUAL_CLOSE"))
                res = await asyncio.to_thread(self.adapter.close_position, ticket, fraction, reason)
                return 200, res
            if method == "PATCH" and "/" not in suffix:
                ticket = sanitize_ticket(suffix)
                sl = float(body.get("sl", 0.0))
                tp = float(body.get("tp", 0.0))
                res = await asyncio.to_thread(self.adapter.modify_position_sl_tp, ticket, sl, tp)
                return 200, res

        return 404, {"error": "Endpoint not found"}

    async def _handle_mcp_sse(self, writer: asyncio.StreamWriter, headers: dict[str, str]) -> None:
        origin = headers.get("origin")
        if origin and not self.config.is_origin_allowed(origin):
            await self._send_http_json(writer, 403, {"error": "CORS origin rejected"})
            writer.close()
            return
        if not self.config.gateway_token:
            await self._send_http_json(writer, 503, {"error": "MT5_GATEWAY_TOKEN not configured"})
            writer.close()
            return
        auth_header = headers.get("authorization", "")
        token = auth_header[7:].strip() if auth_header.lower().startswith("bearer ") else ""
        if not self.config.verify_bearer_token(token):
            await self._send_http_json(writer, 401, {"error": "Unauthorized"})
            writer.close()
            return

        head = (
            "HTTP/1.1 200 OK\r\n"
            "Content-Type: text/event-stream\r\n"
            "Cache-Control: no-cache\r\n"
            "Connection: keep-alive\r\n"
            "X-Content-Type-Options: nosniff\r\n\r\n"
        ).encode("ascii")
        writer.write(head)
        writer.write(b"event: endpoint\ndata: /mcp\n\n")
        await writer.drain()

        try:
            while self._server is not None:
                await asyncio.sleep(self.config.heartbeat_interval_sec)
                hb = json.dumps(
                    {
                        "health": self.adapter.get_health_snapshot().to_dict(),
                        "validation": self.adapter.validator.telemetry.to_dict(),
                    },
                    separators=(",", ":"),
                )
                writer.write(f"event: heartbeat\ndata: {hb}\n\n".encode("utf-8"))
                await writer.drain()
        except Exception:
            pass
        finally:
            try:
                writer.close()
                await writer.wait_closed()
            except Exception:
                pass

    @staticmethod
    async def _send_http_json(
        writer: asyncio.StreamWriter,
        status: int,
        payload: Any,
        cors_origin: str | None = None,
    ) -> None:
        reasons = {
            200: "OK",
            202: "Accepted",
            204: "No Content",
            400: "Bad Request",
            401: "Unauthorized",
            403: "Forbidden",
            404: "Not Found",
            413: "Payload Too Large",
            422: "Unprocessable Entity",
            500: "Internal Server Error",
            502: "Bad Gateway",
            503: "Service Unavailable",
        }
        body = b"" if status in (202, 204) else json.dumps(payload, separators=(",", ":")).encode("utf-8")
        headers = [
            f"HTTP/1.1 {status} {reasons.get(status, 'OK')}",
            "Content-Type: application/json; charset=utf-8",
            f"Content-Length: {len(body)}",
            "Cache-Control: no-store",
            "X-Content-Type-Options: nosniff",
            "Connection: close",
        ]
        if cors_origin:
            headers.append(f"Access-Control-Allow-Origin: {cors_origin}")
            headers.append("Access-Control-Allow-Headers: Authorization, Content-Type")
            headers.append("Access-Control-Allow-Methods: GET, POST, PATCH, OPTIONS")
        raw = ("\r\n".join(headers) + "\r\n\r\n").encode("ascii") + body
        writer.write(raw)
        await writer.drain()


async def main_async() -> None:
    config = GatewayConfig.from_env()
    server = Mt5GatewayServer(config=config)
    stop_event = asyncio.Event()

    loop = asyncio.get_running_loop()
    for sig in (signal.SIGINT, signal.SIGTERM):
        try:
            loop.add_signal_handler(sig, stop_event.set)
        except NotImplementedError:
            pass

    await server.start()
    try:
        await stop_event.wait()
    finally:
        await server.stop()


def main() -> None:
    try:
        asyncio.run(main_async())
    except KeyboardInterrupt:
        sys.exit(0)


if __name__ == "__main__":
    main()
