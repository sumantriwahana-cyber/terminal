from __future__ import annotations

import asyncio
import base64
import json
import os
import struct
import time
import unittest
import urllib.error
import urllib.request
from dataclasses import dataclass
from typing import Any

from backend.mt5_gateway.config import GatewayConfig
from backend.mt5_gateway.mt5_adapter import (
    ACCOUNT_TRADE_MODE_DEMO,
    ACCOUNT_TRADE_MODE_REAL,
    TRADE_RETCODE_DONE,
    Mt5GatewayAdapter,
    Mt5GatewayError,
)
from backend.mt5_gateway.server import Mt5GatewayServer
from backend.mt5_gateway.validator import MarketDataValidator
from backend.mt5_gateway.ws_server import OPCODE_TEXT, encode_ws_frame, read_ws_frame


@dataclass
class FakeAccountInfo:
    login: int = 8841001
    company: str = "MetaQuotes Demo"
    currency: str = "USD"
    balance: float = 25000.0
    equity: float = 25120.0
    margin: float = 400.0
    margin_free: float = 24720.0
    margin_level: float = 6280.0
    leverage: int = 100
    profit: float = 120.0
    trade_mode: int = ACCOUNT_TRADE_MODE_DEMO


@dataclass
class FakeTerminalInfo:
    connected: bool = True


@dataclass
class FakeTick:
    bid: float
    ask: float
    last: float
    volume: float
    volume_real: float
    time_msc: int


@dataclass
class FakePosition:
    ticket: int
    symbol: str
    type: int
    volume: float
    price_open: float
    price_current: float
    sl: float
    tp: float
    profit: float
    time_msc: int


@dataclass
class FakeOrderResult:
    retcode: int
    order: int
    deal: int
    price: float
    volume: float
    comment: str


class FakeMt5Sdk:
    def __init__(self, trade_mode: int = ACCOUNT_TRADE_MODE_DEMO) -> None:
        self.initialized = True
        self.terminal_connected = True
        self.trade_mode = trade_mode
        self.tick_seq = 0
        self.reject_next_order = False
        self.positions: list[FakePosition] = []
        self.init_calls = 0

    def initialize(self, *args: Any, **kwargs: Any) -> bool:
        self.init_calls += 1
        self.initialized = True
        return True

    def login(self, login: int, password: str = "", server: str = "") -> bool:
        return True

    def shutdown(self) -> None:
        self.initialized = False

    def last_error(self) -> tuple[int, str]:
        return (0, "OK")

    def terminal_info(self) -> FakeTerminalInfo | None:
        if not self.terminal_connected:
            return FakeTerminalInfo(connected=False)
        return FakeTerminalInfo(connected=True)

    def account_info(self) -> FakeAccountInfo | None:
        if not self.initialized:
            return None
        return FakeAccountInfo(trade_mode=self.trade_mode)

    def symbol_select(self, symbol: str, enable: bool = True) -> bool:
        return True

    def symbol_info_tick(self, symbol: str) -> FakeTick:
        self.tick_seq += 1
        now_ms = int(time.time() * 1000) + self.tick_seq
        if symbol == "EURUSD":
            base, spread = 1.0850, 0.0002
        elif symbol == "XAUUSD":
            base, spread = 2652.40 + (self.tick_seq * 0.1), 0.30
        else:
            base, spread = 64250.0 + (self.tick_seq * 0.5), 2.5
        return FakeTick(
            bid=base,
            ask=base + spread,
            last=base + spread * 0.5,
            volume=15.0 + self.tick_seq,
            volume_real=15.0 + self.tick_seq,
            time_msc=now_ms,
        )

    def copy_rates_from_pos(self, symbol: str, timeframe: int, start_pos: int, count: int) -> list[dict[str, Any]]:
        now_sec = int(time.time()) - (count * 900)
        if symbol == "EURUSD":
            base = 1.0800
        elif symbol == "XAUUSD":
            base = 2645.0
        else:
            base = 64000.0
        rows = []
        for i in range(count):
            o = base + i * 0.1
            c = o + 0.05
            rows.append(
                {
                    "time": now_sec + i * 900,
                    "open": o,
                    "high": max(o, c) + 0.2,
                    "low": min(o, c) - 0.2,
                    "close": c,
                    "tick_volume": 100.0 + i,
                }
            )
        return rows

    def positions_get(self, **kwargs: Any) -> list[FakePosition]:
        if "ticket" in kwargs:
            t = kwargs["ticket"]
            return [p for p in self.positions if p.ticket == t]
        return list(self.positions)

    def orders_get(self, **kwargs: Any) -> list[Any]:
        return []

    def order_send(self, request: dict[str, Any]) -> FakeOrderResult:
        if self.reject_next_order:
            self.reject_next_order = False
            return FakeOrderResult(retcode=10019, order=0, deal=0, price=0.0, volume=0.0, comment="No money")

        action = request["action"]
        if action == 6:  # TRADE_ACTION_SLTP
            for p in self.positions:
                if p.ticket == request["position"]:
                    p.sl = request["sl"]
                    p.tp = request["tp"]
            return FakeOrderResult(retcode=TRADE_RETCODE_DONE, order=request["position"], deal=0, price=0.0, volume=0.0, comment="Modified")

        if "position" in request:  # Close position
            t = request["position"]
            self.positions = [p for p in self.positions if p.ticket != t]
            return FakeOrderResult(
                retcode=TRADE_RETCODE_DONE,
                order=t,
                deal=t + 1,
                price=request["price"],
                volume=request["volume"],
                comment="Closed",
            )

        # New position
        ticket = 7000 + len(self.positions) + 1
        self.positions.append(
            FakePosition(
                ticket=ticket,
                symbol=request["symbol"],
                type=0 if request["type"] == 0 else 1,
                volume=request["volume"],
                price_open=request["price"],
                price_current=request["price"],
                sl=request["sl"],
                tp=request["tp"],
                profit=25.0,
                time_msc=int(time.time() * 1000),
            )
        )
        return FakeOrderResult(
            retcode=TRADE_RETCODE_DONE,
            order=ticket,
            deal=ticket,
            price=request["price"],
            volume=request["volume"],
            comment="Done",
        )


def encode_masked_ws_frame(opcode: int, payload: bytes) -> bytes:
    mask = os.urandom(4)
    length = len(payload)
    header = bytearray([0x80 | (opcode & 0x0F)])
    if length < 126:
        header.append(0x80 | length)
    elif length <= 0xFFFF:
        header.append(0x80 | 126)
        header.extend(struct.pack("!H", length))
    else:
        header.append(0x80 | 127)
        header.extend(struct.pack("!Q", length))
    masked = bytearray(length)
    for i in range(length):
        masked[i] = payload[i] ^ mask[i % 4]
    return bytes(header) + mask + bytes(masked)


class MarketDataValidatorTests(unittest.TestCase):
    def test_tick_validation_filtering_and_spike_guard(self) -> None:
        v = MarketDataValidator(max_spread_pct=5.0, max_tick_jump_pct=15.0)
        t0 = 1_700_000_000_000

        # Valid tick
        tick, err = v.validate_tick("BTCUSDT", "BTCUSDT", 64000.0, 64005.0, 64002.0, 10.0, 10.0, t0, "MT5")
        self.assertIsNotNone(tick)
        self.assertIsNone(err)
        self.assertAlmostEqual(tick.spread, 5.0)  # type: ignore[union-attr]

        # Duplicate tick
        dup, err = v.validate_tick("BTCUSDT", "BTCUSDT", 64000.0, 64005.0, 64002.0, 10.0, 10.0, t0, "MT5")
        self.assertIsNone(dup)
        self.assertEqual(err, "DUPLICATE_TICK")
        self.assertEqual(v.telemetry.duplicate_ticks_filtered, 1)

        # Out-of-order tick
        ooo, err = v.validate_tick("BTCUSDT", "BTCUSDT", 64001.0, 64006.0, 64003.0, 10.0, 10.0, t0 - 500, "MT5")
        self.assertIsNone(ooo)
        self.assertEqual(err, "OUT_OF_ORDER_TICK")
        self.assertEqual(v.telemetry.out_of_order_ticks_handled, 1)

        # Crossed bid/ask
        inv, err = v.validate_tick("BTCUSDT", "BTCUSDT", 64010.0, 64005.0, 64008.0, 10.0, 10.0, t0 + 100, "MT5")
        self.assertIsNone(inv)
        self.assertEqual(err, "INVALID_BID_ASK")

        # Spike anomaly (>15% sudden jump)
        spike, err = v.validate_tick("BTCUSDT", "BTCUSDT", 85000.0, 85005.0, 85002.0, 10.0, 10.0, t0 + 200, "MT5")
        self.assertIsNone(spike)
        self.assertEqual(err, "PRICE_SPIKE_ANOMALY")

    def test_candle_validation_and_gap_detection(self) -> None:
        v = MarketDataValidator()
        rows = [
            {"time": 1_700_000_000_000, "open": 100.0, "high": 102.0, "low": 99.0, "close": 101.0, "volume": 50},
            {"time": 1_700_000_900_000, "open": 101.0, "high": 103.0, "low": 100.0, "close": 102.0, "volume": 60},
            # Intentional 45m gap on M15 (expected 15m = 900s)
            {"time": 1_700_003_600_000, "open": 102.0, "high": 104.0, "low": 101.0, "close": 103.0, "volume": 70},
        ]
        cleaned, gaps = v.validate_candles(rows, "M15")
        self.assertEqual(len(cleaned), 3)
        self.assertEqual(gaps, 1)


class Mt5AdapterTests(unittest.TestCase):
    def test_mode_isolation_heartbeat_and_orders(self) -> None:
        cfg = GatewayConfig(gateway_token="test-secret-token", max_reconnect_backoff_sec=0.05)
        demo_sdk = FakeMt5Sdk(trade_mode=ACCOUNT_TRADE_MODE_DEMO)
        adapter = Mt5GatewayAdapter(config=cfg, sdk=demo_sdk)

        # LIVE mode on a DEMO MT5 terminal must be blocked
        with self.assertRaises(Mt5GatewayError) as ctx:
            adapter.connect(login="8841001", mode="LIVE")
        self.assertEqual(ctx.exception.code, "MODE_MISMATCH_DEMO_AS_LIVE")

        # DEMO mode succeeds
        info = adapter.connect(login="8841001", mode="DEMO")
        self.assertTrue(info["connected"])
        self.assertEqual(info["balance"], 25000.0)

        # Real-time heartbeat drop triggers reconnection
        demo_sdk.terminal_connected = False
        h1 = adapter.check_heartbeat_and_reconnect()
        self.assertTrue(h1.connected or h1.reconnect_attempts >= 1)
        demo_sdk.terminal_connected = True
        h2 = adapter.check_heartbeat_and_reconnect()
        self.assertTrue(h2.connected)
        self.assertEqual(h2.state, "CONNECTED")

        # Order submission & close
        order = adapter.submit_order(
            symbol="BTCUSDT",
            side="BUY",
            order_type="MARKET",
            volume=0.25,
            sl=63000.0,
            tp=66000.0,
        )
        self.assertEqual(order["status"], "CONFIRMED")
        ticket = order["ticket"]
        self.assertEqual(len(adapter.get_positions()), 1)

        mod = adapter.modify_position_sl_tp(ticket, sl=63200.0, tp=66500.0)
        self.assertEqual(mod["status"], "MODIFIED")

        closed = adapter.close_position(ticket, fraction=1.0, reason="TP_TARGET")
        self.assertEqual(closed["status"], "CLOSED")
        self.assertEqual(len(adapter.get_positions()), 0)

        # Broker rejection surfaces error rather than fake confirmation
        demo_sdk.reject_next_order = True
        with self.assertRaises(Mt5GatewayError):
            adapter.submit_order(symbol="BTCUSDT", side="BUY", order_type="MARKET", volume=0.1)


class LiveServerHttpAndWebSocketTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self) -> None:
        self.token = "unit-test-bearer-token-998877"
        self.config = GatewayConfig(
            host="127.0.0.1",
            port=0,
            gateway_token=self.token,
            tick_poll_interval_sec=0.08,
            heartbeat_interval_sec=0.2,
            heartbeat_timeout_sec=5.0,
        )
        self.sdk = FakeMt5Sdk(trade_mode=ACCOUNT_TRADE_MODE_DEMO)
        self.adapter = Mt5GatewayAdapter(config=self.config, sdk=self.sdk)
        self.adapter.connect(login="8841001", mode="DEMO")
        self.server = Mt5GatewayServer(config=self.config, adapter=self.adapter)
        self.port = await self.server.start()

    async def asyncTearDown(self) -> None:
        await self.server.stop()

    def _http_call(self, path: str, method: str = "GET", body: dict[str, Any] | None = None, auth: bool = True) -> tuple[int, Any]:
        url = f"http://127.0.0.1:{self.port}{path}"
        headers = {"Content-Type": "application/json"}
        if auth:
            headers["Authorization"] = f"Bearer {self.token}"
        data = json.dumps(body).encode("utf-8") if body is not None else None
        req = urllib.request.Request(url, data=data, headers=headers, method=method)
        try:
            with urllib.request.urlopen(req, timeout=3.0) as resp:
                return resp.status, json.loads(resp.read().decode("utf-8"))
        except urllib.error.HTTPError as err:
            return err.code, json.loads(err.read().decode("utf-8"))

    async def test_http_rest_auth_and_endpoints(self) -> None:
        code, health = await asyncio.to_thread(self._http_call, "/health", "GET", None, False)
        self.assertEqual(code, 200)
        self.assertEqual(health["status"], "ok")

        unauth_code, _ = await asyncio.to_thread(self._http_call, "/api/v1/tick?symbol=BTCUSDT", "GET", None, False)
        self.assertEqual(unauth_code, 401)

        tick_code, tick = await asyncio.to_thread(self._http_call, "/api/v1/tick?symbol=BTCUSDT", "GET", None, True)
        self.assertEqual(tick_code, 200)
        self.assertEqual(tick["symbol"], "BTCUSDT")
        self.assertGreater(tick["ask"], tick["bid"])

        candles_code, candles = await asyncio.to_thread(self._http_call, "/api/v1/candles?symbol=BTCUSDT&timeframe=M15&limit=50", "GET", None, True)
        self.assertEqual(candles_code, 200)
        self.assertEqual(len(candles), 50)

        order_code, order = await asyncio.to_thread(
            self._http_call,
            "/api/v1/orders",
            "POST",
            {"symbol": "BTCUSDT", "side": "BUY", "order_type": "MARKET", "volume": 0.1, "sl": 63000.0, "tp": 66000.0},
            True,
        )
        self.assertEqual(order_code, 200)
        self.assertEqual(order["status"], "CONFIRMED")

    async def test_websocket_auth_tick_streaming_heartbeat_and_subscribe(self) -> None:
        reader, writer = await asyncio.open_connection("127.0.0.1", self.port)
        ws_key = base64.b64encode(os.urandom(16)).decode("ascii")
        handshake = (
            "GET /ws/stream?symbol=BTCUSDT&timeframe=M15 HTTP/1.1\r\n"
            f"Host: 127.0.0.1:{self.port}\r\n"
            "Upgrade: websocket\r\n"
            "Connection: Upgrade\r\n"
            f"Sec-WebSocket-Key: {ws_key}\r\n"
            "Sec-WebSocket-Version: 13\r\n\r\n"
        ).encode("ascii")
        writer.write(handshake)
        await writer.drain()

        resp_head = await reader.readuntil(b"\r\n\r\n")
        self.assertIn(b"101 Switching Protocols", resp_head)

        # Expect auth_required prompt
        op, payload = await read_ws_frame(reader)
        self.assertEqual(op, OPCODE_TEXT)
        self.assertEqual(json.loads(payload)["type"], "auth_required")

        # Authenticate via first-frame JSON auth handshake
        auth_msg = json.dumps({"type": "auth", "token": self.token}).encode("utf-8")
        writer.write(encode_masked_ws_frame(OPCODE_TEXT, auth_msg))
        await writer.drain()

        # Send ping and verify pong + real-time tick + heartbeat arrive
        ping_msg = json.dumps({"type": "ping", "client_ts_ms": 123456789}).encode("utf-8")
        writer.write(encode_masked_ws_frame(OPCODE_TEXT, ping_msg))
        await writer.drain()

        seen_types: set[str] = set()
        seen_eurusd = False
        switched = False

        for _ in range(25):
            op, payload = await asyncio.wait_for(read_ws_frame(reader), timeout=2.0)
            if op != OPCODE_TEXT:
                continue
            msg = json.loads(payload.decode("utf-8"))
            mtype = msg.get("type")
            seen_types.add(str(mtype))

            if mtype == "tick":
                sym = msg["data"]["symbol"]
                if sym == "BTCUSDT" and not switched:
                    switched = True
                    sub_msg = json.dumps({"type": "subscribe", "symbol": "EURUSD", "timeframe": "H1"}).encode("utf-8")
                    writer.write(encode_masked_ws_frame(OPCODE_TEXT, sub_msg))
                    await writer.drain()
                elif sym == "EURUSD":
                    seen_eurusd = True

            if {"auth_ok", "status", "candles_snapshot", "tick", "pong", "heartbeat"}.issubset(seen_types) and seen_eurusd:
                break

        writer.close()
        await writer.wait_closed()

        self.assertIn("auth_ok", seen_types)
        self.assertIn("candles_snapshot", seen_types)
        self.assertIn("tick", seen_types)
        self.assertIn("pong", seen_types)
        self.assertIn("heartbeat", seen_types)
        self.assertTrue(seen_eurusd)


class McpGatewayLiveTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self) -> None:
        self.token = "mcp-test-bearer-token-4455"
        self.config = GatewayConfig(
            host="127.0.0.1",
            port=0,
            gateway_token=self.token,
            mcp_allow_order_execution=False,
            heartbeat_interval_sec=0.3,
        )
        self.sdk = FakeMt5Sdk(trade_mode=ACCOUNT_TRADE_MODE_DEMO)
        self.adapter = Mt5GatewayAdapter(config=self.config, sdk=self.sdk)
        self.adapter.connect(login="8841001", mode="DEMO")
        self.server = Mt5GatewayServer(config=self.config, adapter=self.adapter)
        self.port = await self.server.start()

    async def asyncTearDown(self) -> None:
        await self.server.stop()

    def _mcp_call(self, payload: dict[str, Any], auth: bool = True) -> tuple[int, Any]:
        url = f"http://127.0.0.1:{self.port}/mcp"
        headers = {"Content-Type": "application/json"}
        if auth:
            headers["Authorization"] = f"Bearer {self.token}"
        req = urllib.request.Request(url, data=json.dumps(payload).encode("utf-8"), headers=headers, method="POST")
        try:
            with urllib.request.urlopen(req, timeout=3.0) as resp:
                raw = resp.read().decode("utf-8")
                return resp.status, (json.loads(raw) if raw else None)
        except urllib.error.HTTPError as err:
            raw = err.read().decode("utf-8")
            return err.code, (json.loads(raw) if raw else None)

    async def test_mcp_initialize_tools_xauusd_resources_and_execution_guard(self) -> None:
        # Unauthenticated MCP call blocked
        code, _ = await asyncio.to_thread(
            self._mcp_call, {"jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {}}, False
        )
        self.assertEqual(code, 401)

        # Initialize handshake
        code, init_resp = await asyncio.to_thread(
            self._mcp_call, {"jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {}}, True
        )
        self.assertEqual(code, 200)
        self.assertEqual(init_resp["result"]["serverInfo"]["name"], "quantum-ai-mcp-gateway")

        # tools/list + get_supported_pairs includes XAUUSD
        _, tools_resp = await asyncio.to_thread(
            self._mcp_call, {"jsonrpc": "2.0", "id": 2, "method": "tools/list", "params": {}}, True
        )
        tool_names = [t["name"] for t in tools_resp["result"]["tools"]]
        self.assertIn("get_live_tick", tool_names)
        self.assertIn("get_technical_analysis", tool_names)
        self.assertIn("submit_broker_order", tool_names)

        _, pairs_resp = await asyncio.to_thread(
            self._mcp_call,
            {"jsonrpc": "2.0", "id": 3, "method": "tools/call", "params": {"name": "get_supported_pairs", "arguments": {}}},
            True,
        )
        symbols = [p["symbol"] for p in pairs_resp["result"]["structuredContent"]["pairs"]]
        self.assertIn("XAUUSD", symbols)

        # Live tick + technical analysis for XAUUSD
        _, xau_tick_resp = await asyncio.to_thread(
            self._mcp_call,
            {"jsonrpc": "2.0", "id": 4, "method": "tools/call", "params": {"name": "get_live_tick", "arguments": {"symbol": "XAUUSD"}}},
            True,
        )
        xau_tick = xau_tick_resp["result"]["structuredContent"]
        self.assertEqual(xau_tick["symbol"], "XAUUSD")
        self.assertGreater(xau_tick["bid"], 2000.0)

        _, xau_ta_resp = await asyncio.to_thread(
            self._mcp_call,
            {
                "jsonrpc": "2.0",
                "id": 5,
                "method": "tools/call",
                "params": {"name": "get_technical_analysis", "arguments": {"symbol": "XAUUSD", "timeframe": "M15"}},
            },
            True,
        )
        ta = xau_ta_resp["result"]["structuredContent"]
        self.assertEqual(ta["symbol"], "XAUUSD")
        self.assertIn("ema_slope_atr", ta)

        # Execution guard blocks order submission while mcp_allow_order_execution=False
        _, blocked_order = await asyncio.to_thread(
            self._mcp_call,
            {
                "jsonrpc": "2.0",
                "id": 6,
                "method": "tools/call",
                "params": {
                    "name": "submit_broker_order",
                    "arguments": {"symbol": "XAUUSD", "side": "BUY", "volume": 0.1, "confirm_execution": True},
                },
            },
            True,
        )
        self.assertTrue(blocked_order["result"]["isError"])
        self.assertEqual(blocked_order["result"]["structuredContent"]["code"], "MCP_EXECUTION_DISABLED")

        # Resources read for XAUUSD
        _, res_read = await asyncio.to_thread(
            self._mcp_call,
            {"jsonrpc": "2.0", "id": 7, "method": "resources/read", "params": {"uri": "quantum://market/tick/XAUUSD"}},
            True,
        )
        self.assertEqual(res_read["result"]["contents"][0]["mimeType"], "application/json")

    async def test_mcp_sse_endpoint_announcement(self) -> None:
        reader, writer = await asyncio.open_connection("127.0.0.1", self.port)
        req = (
            "GET /mcp/sse HTTP/1.1\r\n"
            f"Host: 127.0.0.1:{self.port}\r\n"
            f"Authorization: Bearer {self.token}\r\n\r\n"
        ).encode("ascii")
        writer.write(req)
        await writer.drain()

        head = await asyncio.wait_for(reader.readuntil(b"\r\n\r\n"), timeout=2.0)
        self.assertIn(b"text/event-stream", head)
        evt = await asyncio.wait_for(reader.readuntil(b"\n\n"), timeout=2.0)
        self.assertIn(b"event: endpoint", evt)
        self.assertIn(b"data: /mcp", evt)

        writer.close()
        await writer.wait_closed()


if __name__ == "__main__":
    unittest.main()
