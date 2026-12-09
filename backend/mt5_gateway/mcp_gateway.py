from __future__ import annotations

import asyncio
import json
import logging
import math
import sys
from typing import Any

from .config import GatewayConfig, VALID_TIMEFRAMES, sanitize_symbol, sanitize_timeframe, sanitize_ticket
from .mt5_adapter import Mt5GatewayAdapter, Mt5GatewayError


logger = logging.getLogger("mt5_gateway.mcp")

SUPPORTED_PAIRS: list[dict[str, Any]] = [
    {"symbol": "BTCUSDT", "display_name": "BTC / USDT", "asset_class": "CRYPTO", "price_decimals": 2, "pip_size": 1.0},
    {"symbol": "XAUUSD", "display_name": "XAU / USD (Gold)", "asset_class": "METALS", "price_decimals": 2, "pip_size": 0.01},
    {"symbol": "ETHUSDT", "display_name": "ETH / USDT", "asset_class": "CRYPTO", "price_decimals": 2, "pip_size": 0.1},
    {"symbol": "SOLUSDT", "display_name": "SOL / USDT", "asset_class": "CRYPTO", "price_decimals": 3, "pip_size": 0.01},
    {"symbol": "XRPUSDT", "display_name": "XRP / USDT", "asset_class": "CRYPTO", "price_decimals": 4, "pip_size": 0.0001},
    {"symbol": "EURUSD", "display_name": "EUR / USD", "asset_class": "FOREX", "price_decimals": 5, "pip_size": 0.0001},
    {"symbol": "GBPUSD", "display_name": "GBP / USD", "asset_class": "FOREX", "price_decimals": 5, "pip_size": 0.0001},
    {"symbol": "USDJPY", "display_name": "USD / JPY", "asset_class": "FOREX", "price_decimals": 3, "pip_size": 0.01},
]


def _ema(values: list[float], period: int) -> list[float]:
    if not values:
        return []
    k = 2.0 / (period + 1)
    out = [values[0]]
    prev = values[0]
    for val in values[1:]:
        prev = val * k + prev * (1.0 - k)
        out.append(prev)
    return out


def _rsi(closes: list[float], period: int = 14) -> float:
    if len(closes) < period + 1:
        return 50.0
    avg_gain = 0.0
    avg_loss = 0.0
    for i in range(1, len(closes)):
        delta = closes[i] - closes[i - 1]
        gain = max(0.0, delta)
        loss = max(0.0, -delta)
        if i <= period:
            avg_gain += gain / period
            avg_loss += loss / period
        else:
            avg_gain = ((avg_gain * (period - 1)) + gain) / period
            avg_loss = ((avg_loss * (period - 1)) + loss) / period
    if avg_loss == 0.0:
        return 100.0
    rs = avg_gain / avg_loss
    return 100.0 - (100.0 / (1.0 + rs))


def _atr(candles: list[dict[str, Any]], period: int = 14) -> list[float]:
    if not candles:
        return []
    trs = [float(candles[0]["high"]) - float(candles[0]["low"])]
    for i in range(1, len(candles)):
        h = float(candles[i]["high"])
        l = float(candles[i]["low"])
        pc = float(candles[i - 1]["close"])
        trs.append(max(h - l, abs(h - pc), abs(l - pc)))
    out: list[float] = []
    prev = sum(trs[: min(period, len(trs))]) / min(period, len(trs))
    for i, tr in enumerate(trs):
        if i < period:
            out.append(sum(trs[: i + 1]) / (i + 1))
        else:
            prev = ((prev * (period - 1)) + tr) / period
            out.append(prev)
    return out


def compute_server_technical_analysis(symbol: str, timeframe: str, candles: list[dict[str, Any]]) -> dict[str, Any]:
    if len(candles) < 5:
        return {
            "symbol": symbol,
            "timeframe": timeframe,
            "status": "INSUFFICIENT_CANDLES",
            "candle_count": len(candles),
        }
    closes = [float(c["close"]) for c in candles]
    ema9 = _ema(closes, 9)
    ema21 = _ema(closes, 21)
    ema50 = _ema(closes, 50)
    atr14 = _atr(candles, 14)
    rsi14 = _rsi(closes, 14)

    last = len(closes) - 1
    safe_atr = max(atr14[last], closes[last] * 0.0001)
    norm_slope = (ema9[last] - ema9[last - 1]) / safe_atr
    prev_slope = (ema9[last - 1] - ema9[last - 2]) / max(atr14[last - 1], closes[last - 1] * 0.0001)
    accel = norm_slope - prev_slope

    if norm_slope > 0.06:
        slope_dir = "UP"
    elif norm_slope < -0.06:
        slope_dir = "DOWN"
    else:
        slope_dir = "FLAT"

    spread_fast_slow = (ema9[last] - ema21[last]) / safe_atr
    if norm_slope > 0.18 and spread_fast_slow > 0.25:
        trend = "STRONG_UP"
    elif norm_slope > 0.05 and ema9[last] > ema21[last]:
        trend = "UP"
    elif norm_slope < -0.18 and spread_fast_slow < -0.25:
        trend = "STRONG_DOWN"
    elif norm_slope < -0.05 and ema9[last] < ema21[last]:
        trend = "DOWN"
    else:
        trend = "SIDEWAYS"

    return {
        "symbol": symbol,
        "timeframe": timeframe,
        "close": round(closes[last], 5),
        "ema9": round(ema9[last], 5),
        "ema21": round(ema21[last], 5),
        "ema50": round(ema50[last], 5),
        "rsi14": round(rsi14, 2),
        "atr14": round(atr14[last], 5),
        "ema_slope_atr": {
            "direction": slope_dir,
            "normalized_slope": round(norm_slope, 4),
            "acceleration": round(accel, 4),
            "strength_pct": round(min(100.0, abs(norm_slope) * 100.0), 2),
            "trend_classification": trend,
        },
    }


class McpGatewayHandler:
    """
    Model Context Protocol (MCP) Gateway exposing MT5 Market Data, Validation Telemetry,
    Technical Analysis (including XAUUSD Gold), and guarded Broker Execution tools
    over JSON-RPC 2.0 (HTTP Streamable / SSE / Stdio).
    """

    PROTOCOL_VERSION = "2025-03-26"

    def __init__(self, config: GatewayConfig, adapter: Mt5GatewayAdapter) -> None:
        self.config = config
        self.adapter = adapter

    def list_tools(self) -> list[dict[str, Any]]:
        return [
            {
                "name": "get_supported_pairs",
                "description": "List all supported Crypto, Forex, and Metals trading pairs including XAUUSD.",
                "inputSchema": {"type": "object", "properties": {}, "additionalProperties": False},
            },
            {
                "name": "get_live_tick",
                "description": "Fetch validated real-time Bid, Ask, Last, Spread, Volume, and Market Session for a pair (e.g. XAUUSD, BTCUSDT, EURUSD).",
                "inputSchema": {
                    "type": "object",
                    "properties": {
                        "symbol": {"type": "string", "description": "Trading pair symbol, e.g. XAUUSD, BTCUSDT, EURUSD"}
                    },
                    "required": ["symbol"],
                    "additionalProperties": False,
                },
            },
            {
                "name": "get_historical_candles",
                "description": "Fetch validated OHLCV candles and gap-detection telemetry for a symbol and timeframe.",
                "inputSchema": {
                    "type": "object",
                    "properties": {
                        "symbol": {"type": "string", "description": "Trading pair symbol, e.g. XAUUSD"},
                        "timeframe": {"type": "string", "enum": list(VALID_TIMEFRAMES), "default": "M15"},
                        "limit": {"type": "integer", "minimum": 10, "maximum": 500, "default": 120},
                    },
                    "required": ["symbol"],
                    "additionalProperties": False,
                },
            },
            {
                "name": "get_technical_analysis",
                "description": "Run quantitative EMA(9/21/50), RSI(14), ATR(14), and EMA Slope + ATR trend analysis on live validated candles.",
                "inputSchema": {
                    "type": "object",
                    "properties": {
                        "symbol": {"type": "string", "description": "Trading pair symbol, e.g. XAUUSD"},
                        "timeframe": {"type": "string", "enum": list(VALID_TIMEFRAMES), "default": "M15"},
                    },
                    "required": ["symbol"],
                    "additionalProperties": False,
                },
            },
            {
                "name": "get_gateway_health",
                "description": "Inspect MT5 adapter connection state, reconnect attempts, heartbeat age, and market data validation telemetry.",
                "inputSchema": {"type": "object", "properties": {}, "additionalProperties": False},
            },
            {
                "name": "get_account_overview",
                "description": "Fetch live MT5 broker account balance, equity, margin, free margin, and leverage.",
                "inputSchema": {"type": "object", "properties": {}, "additionalProperties": False},
            },
            {
                "name": "get_open_positions",
                "description": "List all currently open MT5 broker positions and pending orders.",
                "inputSchema": {"type": "object", "properties": {}, "additionalProperties": False},
            },
            {
                "name": "submit_broker_order",
                "description": "Submit a validated order to the connected MT5 broker. Requires MCP_ALLOW_ORDER_EXECUTION=true and confirm_execution=true.",
                "inputSchema": {
                    "type": "object",
                    "properties": {
                        "symbol": {"type": "string"},
                        "side": {"type": "string", "enum": ["BUY", "SELL"]},
                        "order_type": {"type": "string", "enum": ["MARKET", "BUY_LIMIT", "SELL_LIMIT", "BUY_STOP", "SELL_STOP"], "default": "MARKET"},
                        "volume": {"type": "number", "exclusiveMinimum": 0.0, "maximum": 100.0},
                        "price": {"type": "number", "exclusiveMinimum": 0.0},
                        "sl": {"type": "number", "minimum": 0.0, "default": 0.0},
                        "tp": {"type": "number", "minimum": 0.0, "default": 0.0},
                        "confirm_execution": {"type": "boolean", "description": "Must explicitly be true to execute."},
                    },
                    "required": ["symbol", "side", "volume", "confirm_execution"],
                    "additionalProperties": False,
                },
            },
            {
                "name": "close_broker_position",
                "description": "Close an open MT5 position by ticket. Requires MCP_ALLOW_ORDER_EXECUTION=true and confirm_execution=true.",
                "inputSchema": {
                    "type": "object",
                    "properties": {
                        "ticket": {"type": "string"},
                        "fraction": {"type": "number", "minimum": 0.05, "maximum": 1.0, "default": 1.0},
                        "reason": {"type": "string", "default": "MCP_AGENT_CLOSE"},
                        "confirm_execution": {"type": "boolean"},
                    },
                    "required": ["ticket", "confirm_execution"],
                    "additionalProperties": False,
                },
            },
        ]

    def list_resources(self) -> list[dict[str, Any]]:
        return [
            {
                "uri": "quantum://market/pairs",
                "name": "Supported Trading Pairs",
                "description": "Catalog of supported pairs including XAUUSD (Gold), Crypto, and Major FX pairs.",
                "mimeType": "application/json",
            },
            {
                "uri": "quantum://gateway/health",
                "name": "MT5 Gateway Health & Validation Telemetry",
                "description": "Current MT5 connection health, heartbeat status, and tick validation counters.",
                "mimeType": "application/json",
            },
        ]

    def list_resource_templates(self) -> list[dict[str, Any]]:
        return [
            {
                "uriTemplate": "quantum://market/tick/{symbol}",
                "name": "Live Market Tick",
                "description": "Validated real-time Bid/Ask/Last tick for a trading pair such as XAUUSD.",
                "mimeType": "application/json",
            }
        ]

    def list_prompts(self) -> list[dict[str, Any]]:
        return [
            {
                "name": "analyze_pair",
                "description": "Structured risk-first quantitative market briefing for any supported pair (e.g. XAUUSD, BTCUSDT).",
                "arguments": [
                    {"name": "symbol", "description": "Pair symbol such as XAUUSD", "required": True},
                    {"name": "timeframe", "description": "Chart timeframe such as M15 or H1", "required": False},
                ],
            }
        ]

    async def handle_jsonrpc(self, raw_message: Any) -> dict[str, Any] | None:
        if not isinstance(raw_message, dict) or raw_message.get("jsonrpc") != "2.0":
            req_id = raw_message.get("id") if isinstance(raw_message, dict) else None
            return self._error_response(req_id, -32600, "Invalid JSON-RPC 2.0 Request")

        req_id = raw_message.get("id")
        method = raw_message.get("method")
        params = raw_message.get("params") or {}

        if not isinstance(method, str):
            return self._error_response(req_id, -32600, "Missing JSON-RPC method")
        if not isinstance(params, dict):
            return self._error_response(req_id, -32602, "Params must be a JSON object")

        # Notifications have no id and do not return a JSON-RPC body
        if req_id is None and method.startswith("notifications/"):
            return None

        try:
            if method == "initialize":
                result = {
                    "protocolVersion": self.PROTOCOL_VERSION,
                    "capabilities": {
                        "tools": {"listChanged": False},
                        "resources": {"subscribe": False, "listChanged": False},
                        "prompts": {"listChanged": False},
                    },
                    "serverInfo": {
                        "name": "quantum-ai-mcp-gateway",
                        "version": "1.0.0",
                    },
                }
                return self._ok_response(req_id, result)

            if method == "ping":
                return self._ok_response(req_id, {})

            if method == "tools/list":
                return self._ok_response(req_id, {"tools": self.list_tools()})

            if method == "tools/call":
                tool_name = str(params.get("name", ""))
                arguments = params.get("arguments") or {}
                if not isinstance(arguments, dict):
                    return self._error_response(req_id, -32602, "Tool arguments must be an object")
                tool_res = await self._execute_tool(tool_name, arguments)
                return self._ok_response(req_id, tool_res)

            if method == "resources/list":
                return self._ok_response(req_id, {"resources": self.list_resources()})

            if method == "resources/templates/list":
                return self._ok_response(req_id, {"resourceTemplates": self.list_resource_templates()})

            if method == "resources/read":
                uri = str(params.get("uri", ""))
                res_payload = await self._read_resource(uri)
                return self._ok_response(req_id, res_payload)

            if method == "prompts/list":
                return self._ok_response(req_id, {"prompts": self.list_prompts()})

            if method == "prompts/get":
                p_name = str(params.get("name", ""))
                p_args = params.get("arguments") or {}
                prompt_res = self._get_prompt(p_name, p_args if isinstance(p_args, dict) else {})
                return self._ok_response(req_id, prompt_res)

            return self._error_response(req_id, -32601, f"Method not found: {method}")
        except ValueError as exc:
            return self._error_response(req_id, -32602, str(exc))
        except Mt5GatewayError as exc:
            return self._error_response(req_id, -32001, f"{exc.code}: {exc}")
        except Exception as exc:
            logger.exception("MCP internal error on method %s", method)
            return self._error_response(req_id, -32603, "Internal MCP gateway error")

    async def _execute_tool(self, name: str, args: dict[str, Any]) -> dict[str, Any]:
        try:
            data: Any
            if name == "get_supported_pairs":
                data = {"pairs": SUPPORTED_PAIRS}
            elif name == "get_live_tick":
                sym = sanitize_symbol(str(args.get("symbol", "")))
                tick = await asyncio.to_thread(self.adapter.get_tick, sym)
                data = tick.to_dict()
            elif name == "get_historical_candles":
                sym = sanitize_symbol(str(args.get("symbol", "")))
                tf = sanitize_timeframe(str(args.get("timeframe", "M15")))
                limit = int(args.get("limit", 120))
                data = await asyncio.to_thread(self.adapter.get_candles, sym, tf, limit)
            elif name == "get_technical_analysis":
                sym = sanitize_symbol(str(args.get("symbol", "")))
                tf = sanitize_timeframe(str(args.get("timeframe", "M15")))
                candle_bundle = await asyncio.to_thread(self.adapter.get_candles, sym, tf, 150)
                data = compute_server_technical_analysis(sym, tf, candle_bundle["candles"])
                data["provider"] = candle_bundle["provider"]
            elif name == "get_gateway_health":
                data = {
                    "health": self.adapter.get_health_snapshot().to_dict(),
                    "validation": self.adapter.validator.telemetry.to_dict(),
                    "mcp_order_execution_enabled": self.config.mcp_allow_order_execution,
                }
            elif name == "get_account_overview":
                data = await asyncio.to_thread(self.adapter.get_account_info)
            elif name == "get_open_positions":
                positions = await asyncio.to_thread(self.adapter.get_positions)
                orders = await asyncio.to_thread(self.adapter.get_pending_orders)
                data = {"positions": positions, "pending_orders": orders}
            elif name == "submit_broker_order":
                if not self.config.mcp_allow_order_execution:
                    raise Mt5GatewayError(
                        "MCP order execution is disabled. Set MCP_ALLOW_ORDER_EXECUTION=true to allow agent order routing.",
                        status_code=403,
                        code="MCP_EXECUTION_DISABLED",
                    )
                if args.get("confirm_execution") is not True:
                    raise Mt5GatewayError(
                        "Explicit confirm_execution=true is required before sending any broker order.",
                        status_code=400,
                        code="CONFIRMATION_REQUIRED",
                    )
                data = await asyncio.to_thread(
                    self.adapter.submit_order,
                    str(args.get("symbol", "")),
                    str(args.get("side", "")),
                    str(args.get("order_type", "MARKET")),
                    float(args.get("volume", 0.0)),
                    float(args["price"]) if args.get("price") is not None else None,
                    float(args.get("sl", 0.0)),
                    float(args.get("tp", 0.0)),
                    "MCP_AGENT",
                )
            elif name == "close_broker_position":
                if not self.config.mcp_allow_order_execution:
                    raise Mt5GatewayError(
                        "MCP order execution is disabled.",
                        status_code=403,
                        code="MCP_EXECUTION_DISABLED",
                    )
                if args.get("confirm_execution") is not True:
                    raise Mt5GatewayError(
                        "Explicit confirm_execution=true is required to close positions.",
                        status_code=400,
                        code="CONFIRMATION_REQUIRED",
                    )
                ticket = sanitize_ticket(str(args.get("ticket", "")))
                fraction = float(args.get("fraction", 1.0))
                reason = str(args.get("reason", "MCP_AGENT_CLOSE"))
                data = await asyncio.to_thread(self.adapter.close_position, ticket, fraction, reason)
            else:
                raise ValueError(f"Unknown MCP tool: {name}")

            return {
                "content": [{"type": "text", "text": json.dumps(data, separators=(",", ":"))}],
                "structuredContent": data,
                "isError": False,
            }
        except (ValueError, Mt5GatewayError) as exc:
            err_obj = {"error": str(exc), "code": getattr(exc, "code", "INVALID_ARGUMENTS")}
            return {
                "content": [{"type": "text", "text": json.dumps(err_obj)}],
                "structuredContent": err_obj,
                "isError": True,
            }

    async def _read_resource(self, uri: str) -> dict[str, Any]:
        if uri == "quantum://market/pairs":
            payload = json.dumps({"pairs": SUPPORTED_PAIRS}, indent=2)
            return {"contents": [{"uri": uri, "mimeType": "application/json", "text": payload}]}
        if uri == "quantum://gateway/health":
            payload = json.dumps(
                {
                    "health": self.adapter.get_health_snapshot().to_dict(),
                    "validation": self.adapter.validator.telemetry.to_dict(),
                },
                indent=2,
            )
            return {"contents": [{"uri": uri, "mimeType": "application/json", "text": payload}]}
        if uri.startswith("quantum://market/tick/"):
            sym = sanitize_symbol(uri[len("quantum://market/tick/") :])
            tick = await asyncio.to_thread(self.adapter.get_tick, sym)
            return {"contents": [{"uri": uri, "mimeType": "application/json", "text": json.dumps(tick.to_dict(), indent=2)}]}
        raise ValueError(f"Unknown MCP resource URI: {uri}")

    @staticmethod
    def _get_prompt(name: str, args: dict[str, Any]) -> dict[str, Any]:
        if name != "analyze_pair":
            raise ValueError(f"Unknown prompt: {name}")
        sym = sanitize_symbol(str(args.get("symbol", "XAUUSD")))
        tf = sanitize_timeframe(str(args.get("timeframe", "M15")))
        return {
            "description": f"Quantitative analysis workflow for {sym} on {tf}",
            "messages": [
                {
                    "role": "user",
                    "content": {
                        "type": "text",
                        "text": (
                            f"Analyze {sym} on the {tf} timeframe using `get_live_tick`, "
                            f"`get_technical_analysis`, and `get_gateway_health`. Summarize trend classification "
                            f"from EMA Slope + ATR, Bid/Ask spread suitability, key support/resistance, and "
                            f"explicit invalidation levels before any execution decision."
                        ),
                    },
                }
            ],
        }

    @staticmethod
    def _ok_response(req_id: Any, result: dict[str, Any]) -> dict[str, Any]:
        return {"jsonrpc": "2.0", "id": req_id, "result": result}

    @staticmethod
    def _error_response(req_id: Any, code: int, message: str) -> dict[str, Any]:
        return {"jsonrpc": "2.0", "id": req_id, "error": {"code": code, "message": message}}


async def serve_mcp_stdio(handler: McpGatewayHandler) -> None:
    """Runs MCP JSON-RPC 2.0 over newline-delimited stdin/stdout for local CLI/IDE MCP clients."""
    loop = asyncio.get_running_loop()
    reader = asyncio.StreamReader()
    protocol = asyncio.StreamReaderProtocol(reader)
    await loop.connect_read_pipe(lambda: protocol, sys.stdin)

    while True:
        line = await reader.readline()
        if not line:
            break
        raw_text = line.decode("utf-8", errors="replace").strip()
        if not raw_text:
            continue
        try:
            msg = json.loads(raw_text)
        except Exception:
            err = McpGatewayHandler._error_response(None, -32700, "Parse error")
            sys.stdout.write(json.dumps(err) + "\n")
            sys.stdout.flush()
            continue

        resp = await handler.handle_jsonrpc(msg)
        if resp is not None:
            sys.stdout.write(json.dumps(resp, separators=(",", ":")) + "\n")
            sys.stdout.flush()


def main_stdio() -> None:
    config = GatewayConfig.from_env()
    adapter = Mt5GatewayAdapter(config=config)
    handler = McpGatewayHandler(config=config, adapter=adapter)
    try:
        asyncio.run(serve_mcp_stdio(handler))
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main_stdio()
