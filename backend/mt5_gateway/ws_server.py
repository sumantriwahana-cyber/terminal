from __future__ import annotations

import asyncio
import base64
import hashlib
import json
import logging
import struct
import time
from dataclasses import dataclass, field
from typing import Any

from .config import GatewayConfig, sanitize_symbol, sanitize_timeframe
from .mt5_adapter import Mt5GatewayAdapter, Mt5GatewayError


logger = logging.getLogger("mt5_gateway.ws")

WS_MAGIC_GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11"
MAX_WS_FRAME_BYTES = 1_048_576  # 1 MB guard

OPCODE_CONTINUATION = 0x0
OPCODE_TEXT = 0x1
OPCODE_BINARY = 0x2
OPCODE_CLOSE = 0x8
OPCODE_PING = 0x9
OPCODE_PONG = 0xA


def compute_ws_accept_key(sec_websocket_key: str) -> str:
    digest = hashlib.sha1((sec_websocket_key.strip() + WS_MAGIC_GUID).encode("utf-8")).digest()
    return base64.b64encode(digest).decode("ascii")


def encode_ws_frame(opcode: int, payload: bytes = b"") -> bytes:
    header = bytearray([0x80 | (opcode & 0x0F)])
    length = len(payload)
    if length < 126:
        header.append(length)
    elif length <= 0xFFFF:
        header.append(126)
        header.extend(struct.pack("!H", length))
    else:
        header.append(127)
        header.extend(struct.pack("!Q", length))
    return bytes(header) + payload


async def read_ws_frame(reader: asyncio.StreamReader) -> tuple[int, bytes]:
    first_two = await reader.readexactly(2)
    b1, b2 = first_two[0], first_two[1]
    opcode = b1 & 0x0F
    masked = (b2 & 0x80) != 0
    length = b2 & 0x7F

    if length == 126:
        length = struct.unpack("!H", await reader.readexactly(2))[0]
    elif length == 127:
        length = struct.unpack("!Q", await reader.readexactly(8))[0]

    if length > MAX_WS_FRAME_BYTES:
        raise ValueError(f"WebSocket frame too large: {length} bytes")

    mask_key = await reader.readexactly(4) if masked else b""
    payload = await reader.readexactly(length) if length > 0 else b""

    if masked and length > 0:
        unmasked = bytearray(length)
        for i in range(length):
            unmasked[i] = payload[i] ^ mask_key[i % 4]
        payload = bytes(unmasked)

    return opcode, payload


@dataclass
class WsClientSession:
    client_id: str
    writer: asyncio.StreamWriter
    symbol: str = "BTCUSDT"
    timeframe: str = "M15"
    authenticated: bool = False
    last_activity_mono: float = field(default_factory=time.monotonic)
    last_sent_tick_ts: int = 0
    send_lock: asyncio.Lock = field(default_factory=asyncio.Lock)
    closed: bool = False

    async def send_json(self, payload: dict[str, Any]) -> bool:
        if self.closed:
            return False
        raw = json.dumps(payload, separators=(",", ":")).encode("utf-8")
        return await self.send_frame(OPCODE_TEXT, raw)

    async def send_frame(self, opcode: int, payload: bytes = b"") -> bool:
        if self.closed:
            return False
        async with self.send_lock:
            if self.closed:
                return False
            try:
                self.writer.write(encode_ws_frame(opcode, payload))
                await self.writer.drain()
                return True
            except Exception:
                self.closed = True
                return False


class WebSocketStreamHub:
    """
    Manages WebSocket clients, real-time validated tick/candle broadcasting,
    client subscription updates, heartbeat ping/pong liveness, and adapter health broadcasts.
    """

    def __init__(self, config: GatewayConfig, adapter: Mt5GatewayAdapter) -> None:
        self.config = config
        self.adapter = adapter
        self._clients: dict[str, WsClientSession] = {}
        self._clients_lock = asyncio.Lock()
        self._client_seq = 0
        self._tasks: list[asyncio.Task[Any]] = []
        self._running = False
        self._last_candle_push_by_key: dict[tuple[str, str], float] = {}

    def start(self) -> None:
        if self._running:
            return
        self._running = True
        self._tasks = [
            asyncio.create_task(self._tick_broadcast_loop(), name="mt5-ws-tick-loop"),
            asyncio.create_task(self._heartbeat_monitor_loop(), name="mt5-ws-heartbeat-loop"),
        ]

    async def stop(self) -> None:
        self._running = False
        for t in self._tasks:
            t.cancel()
        if self._tasks:
            await asyncio.gather(*self._tasks, return_exceptions=True)
        self._tasks.clear()
        async with self._clients_lock:
            clients = list(self._clients.values())
            self._clients.clear()
        for c in clients:
            await c.send_frame(OPCODE_CLOSE, struct.pack("!H", 1001) + b"Server shutdown")
            c.closed = True
            try:
                c.writer.close()
                await c.writer.wait_closed()
            except Exception:
                pass

    async def handle_websocket_upgrade(
        self,
        reader: asyncio.StreamReader,
        writer: asyncio.StreamWriter,
        headers: dict[str, str],
        query_params: dict[str, str],
    ) -> None:
        origin = headers.get("origin")
        if not self.config.is_origin_allowed(origin):
            writer.write(b"HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\n\r\n")
            await writer.drain()
            writer.close()
            return

        if not self.config.gateway_token:
            writer.write(b"HTTP/1.1 503 Service Unavailable\r\nContent-Length: 0\r\n\r\n")
            await writer.drain()
            writer.close()
            return

        ws_key = headers.get("sec-websocket-key", "")
        if not ws_key:
            writer.write(b"HTTP/1.1 400 Bad Request\r\nContent-Length: 0\r\n\r\n")
            await writer.drain()
            writer.close()
            return

        try:
            symbol = sanitize_symbol(query_params.get("symbol", "BTCUSDT"))
            timeframe = sanitize_timeframe(query_params.get("timeframe", "M15"))
        except ValueError:
            writer.write(b"HTTP/1.1 400 Bad Request\r\nContent-Length: 0\r\n\r\n")
            await writer.drain()
            writer.close()
            return

        # Support Authorization: Bearer <token> during upgrade OR first-frame JSON auth handshake
        auth_header = headers.get("authorization", "")
        pre_authenticated = False
        if auth_header.lower().startswith("bearer "):
            token = auth_header[7:].strip()
            if not self.config.verify_bearer_token(token):
                writer.write(b"HTTP/1.1 401 Unauthorized\r\nContent-Length: 0\r\n\r\n")
                await writer.drain()
                writer.close()
                return
            pre_authenticated = True

        accept_key = compute_ws_accept_key(ws_key)
        response = (
            "HTTP/1.1 101 Switching Protocols\r\n"
            "Upgrade: websocket\r\n"
            "Connection: Upgrade\r\n"
            f"Sec-WebSocket-Accept: {accept_key}\r\n\r\n"
        ).encode("ascii")
        writer.write(response)
        await writer.drain()

        async with self._clients_lock:
            self._client_seq += 1
            cid = f"ws-{self._client_seq}"
            session = WsClientSession(
                client_id=cid,
                writer=writer,
                symbol=symbol,
                timeframe=timeframe,
                authenticated=pre_authenticated,
            )
            self._clients[cid] = session

        try:
            if pre_authenticated:
                await self._send_initial_snapshot(session)
            else:
                await session.send_json({"type": "auth_required", "message": "Send auth frame within 5s"})

            await self._client_receive_loop(reader, session)
        except asyncio.IncompleteReadError:
            pass
        except asyncio.CancelledError:
            pass
        except Exception as exc:
            logger.debug("WebSocket session %s ended: %s", cid, exc)
        finally:
            session.closed = True
            async with self._clients_lock:
                self._clients.pop(cid, None)
            try:
                writer.close()
                await writer.wait_closed()
            except Exception:
                pass

    async def _send_initial_snapshot(self, session: WsClientSession) -> None:
        health = self.adapter.get_health_snapshot().to_dict()
        await session.send_json(
            {
                "type": "status",
                "symbol": session.symbol,
                "timeframe": session.timeframe,
                "health": health,
                "validation": self.adapter.validator.telemetry.to_dict(),
            }
        )
        try:
            candles_payload = await asyncio.to_thread(
                self.adapter.get_candles, session.symbol, session.timeframe, 150
            )
            await session.send_json({"type": "candles_snapshot", **candles_payload})
        except Mt5GatewayError:
            pass

    async def _client_receive_loop(self, reader: asyncio.StreamReader, session: WsClientSession) -> None:
        while self._running and not session.closed:
            timeout = 5.0 if not session.authenticated else self.config.heartbeat_timeout_sec
            try:
                opcode, payload = await asyncio.wait_for(read_ws_frame(reader), timeout=timeout)
            except asyncio.TimeoutError:
                reason = b"Auth timeout" if not session.authenticated else b"Heartbeat timeout"
                await session.send_frame(OPCODE_CLOSE, struct.pack("!H", 1008) + reason)
                break

            session.last_activity_mono = time.monotonic()

            if opcode == OPCODE_CLOSE:
                await session.send_frame(OPCODE_CLOSE, payload[:2] if len(payload) >= 2 else b"")
                break
            elif opcode == OPCODE_PING:
                await session.send_frame(OPCODE_PONG, payload)
                continue
            elif opcode == OPCODE_PONG:
                continue
            elif opcode != OPCODE_TEXT:
                continue

            try:
                msg = json.loads(payload.decode("utf-8"))
            except Exception:
                await session.send_json({"type": "error", "code": "INVALID_JSON", "message": "Malformed JSON frame"})
                continue

            msg_type = str(msg.get("type", "")).strip().lower()
            if msg_type == "auth":
                token = str(msg.get("token", ""))
                if self.config.verify_bearer_token(token):
                    session.authenticated = True
                    await session.send_json({"type": "auth_ok", "client_id": session.client_id})
                    await self._send_initial_snapshot(session)
                else:
                    await session.send_json({"type": "auth_error", "message": "Invalid bearer token"})
                    await session.send_frame(OPCODE_CLOSE, struct.pack("!H", 4001) + b"Unauthorized")
                    break
                continue

            if not session.authenticated:
                await session.send_json({"type": "auth_error", "message": "Authenticate first"})
                await session.send_frame(OPCODE_CLOSE, struct.pack("!H", 4001) + b"Unauthorized")
                break

            if msg_type == "ping":
                await session.send_json(
                    {
                        "type": "pong",
                        "client_ts_ms": msg.get("client_ts_ms", 0),
                        "server_ts_ms": int(time.time() * 1000),
                    }
                )
            elif msg_type == "subscribe":
                try:
                    new_sym = sanitize_symbol(str(msg.get("symbol", session.symbol)))
                    new_tf = sanitize_timeframe(str(msg.get("timeframe", session.timeframe)))
                    session.symbol = new_sym
                    session.timeframe = new_tf
                    session.last_sent_tick_ts = 0
                    await self._send_initial_snapshot(session)
                except ValueError as exc:
                    await session.send_json({"type": "error", "code": "INVALID_SUBSCRIPTION", "message": str(exc)})

    async def _tick_broadcast_loop(self) -> None:
        while self._running:
            try:
                async with self._clients_lock:
                    active_clients = [c for c in self._clients.values() if c.authenticated and not c.closed]

                if active_clients:
                    symbols = sorted({c.symbol for c in active_clients})
                    ticks_by_symbol: dict[str, dict[str, Any]] = {}
                    for sym in symbols:
                        try:
                            tick = await asyncio.to_thread(self.adapter.get_tick, sym)
                            ticks_by_symbol[sym] = tick.to_dict()
                        except Mt5GatewayError:
                            pass

                    now_mono = time.monotonic()
                    candle_pairs = {(c.symbol, c.timeframe) for c in active_clients}
                    candles_by_pair: dict[tuple[str, str], dict[str, Any]] = {}
                    for sym, tf in candle_pairs:
                        last_push = self._last_candle_push_by_key.get((sym, tf), 0.0)
                        if now_mono - last_push >= 5.0:
                            try:
                                c_res = await asyncio.to_thread(self.adapter.get_candles, sym, tf, 5)
                                if c_res["candles"]:
                                    candles_by_pair[(sym, tf)] = c_res["candles"][-1]
                                    self._last_candle_push_by_key[(sym, tf)] = now_mono
                            except Mt5GatewayError:
                                pass

                    for client in active_clients:
                        t_data = ticks_by_symbol.get(client.symbol)
                        if t_data is not None and t_data["timestamp_ms"] > client.last_sent_tick_ts:
                            ok = await client.send_json({"type": "tick", "data": t_data})
                            if ok:
                                client.last_sent_tick_ts = t_data["timestamp_ms"]

                        latest_candle = candles_by_pair.get((client.symbol, client.timeframe))
                        if latest_candle is not None:
                            await client.send_json(
                                {
                                    "type": "candle",
                                    "symbol": client.symbol,
                                    "timeframe": client.timeframe,
                                    "data": latest_candle,
                                }
                            )
            except asyncio.CancelledError:
                raise
            except Exception as exc:
                logger.warning("Tick broadcast iteration error: %s", exc)

            await asyncio.sleep(self.config.tick_poll_interval_sec)

    async def _heartbeat_monitor_loop(self) -> None:
        while self._running:
            try:
                health = await asyncio.to_thread(self.adapter.check_heartbeat_and_reconnect)
                now_ms = int(time.time() * 1000)
                hb_payload = {
                    "type": "heartbeat",
                    "server_ts_ms": now_ms,
                    "health": health.to_dict(),
                    "validation": self.adapter.validator.telemetry.to_dict(),
                }
                async with self._clients_lock:
                    clients = [c for c in self._clients.values() if c.authenticated and not c.closed]
                for client in clients:
                    await client.send_frame(OPCODE_PING, str(now_ms).encode("ascii"))
                    await client.send_json(hb_payload)
            except asyncio.CancelledError:
                raise
            except Exception as exc:
                logger.warning("Heartbeat monitor error: %s", exc)

            await asyncio.sleep(self.config.heartbeat_interval_sec)
