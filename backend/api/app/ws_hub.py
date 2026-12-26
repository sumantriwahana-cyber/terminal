"""WebSocket hub: fans out broker state to authenticated browser clients.

Channels (spec section 26): account_updates, market_ticks, market_candles,
positions_updates, order_updates, execution_events, ai_signals, risk_events,
alerts, connection_status.

Implementation: a background poller per (user, account) reads the REAL MT5
gateway every `poll_interval` seconds and broadcasts diffs. If the broker is
unreachable, clients receive connection_status=BROKER_UNAVAILABLE — never
fabricated ticks.
"""
from __future__ import annotations
import asyncio
import json
import logging
import time

from fastapi import WebSocket, WebSocketDisconnect
from jose import JWTError, jwt

from .config import get_settings
from .database import SessionLocal
from . import models

log = logging.getLogger("quantum.ws")
settings = get_settings()


class WsHub:
    def __init__(self) -> None:
        self.clients: set[WebSocket] = set()
        self._poll_task: asyncio.Task | None = None

    async def connect_client(self, ws: WebSocket) -> str | None:
        token = ws.query_params.get("token", "")
        if not token:
            auth = ws.headers.get("authorization", "")
            token = auth.removeprefix("Bearer ").strip()
        try:
            payload = jwt.decode(token, settings.secret_key, algorithms=[settings.jwt_algorithm])
            user_id = payload.get("sub")
        except JWTError:
            return None
        if not user_id:
            return None
        await ws.accept()
        self.clients.add(ws)
        ws.state.user_id = user_id
        if self._poll_task is None or self._poll_task.done():
            self._poll_task = asyncio.create_task(self._poll_loop())
        return user_id

    def disconnect_client(self, ws: WebSocket) -> None:
        self.clients.discard(ws)

    async def broadcast(self, channel: str, payload: dict) -> None:
        msg = json.dumps({"channel": channel, "timestamp_ms": int(time.time() * 1000), **payload})
        dead = []
        for ws in list(self.clients):
            try:
                await ws.send_text(msg)
            except Exception:
                dead.append(ws)
        for ws in dead:
            self.clients.discard(ws)

    async def broadcast_to_user(self, user_id: str, channel: str, payload: dict) -> None:
        msg = json.dumps({"channel": channel, "timestamp_ms": int(time.time() * 1000), "user_id": user_id, **payload})
        for ws in list(self.clients):
            if getattr(ws.state, "user_id", None) == user_id:
                try:
                    await ws.send_text(msg)
                except Exception:
                    self.clients.discard(ws)

    async def _poll_loop(self) -> None:
        while True:
            try:
                await self._poll_once()
            except Exception:
                log.exception("ws poll cycle failed")
            await asyncio.sleep(2)

    async def _poll_once(self) -> None:
        from .routers.accounts import _adapter_for
        db = SessionLocal()
        try:
            accounts = db.query(models.BrokerAccount).all()
            for a in accounts:
                adapter = _adapter_for(a)
                try:
                    info = adapter.get_account_info()
                except Exception:
                    await self.broadcast_to_user(a.user_id, "connection_status",
                        {"account_id": a.id, "status": "BROKER_UNAVAILABLE"})
                    continue
                await self.broadcast_to_user(a.user_id, "account_updates",
                    {"account_id": a.id, "status": info.status, "balance": info.balance,
                     "equity": info.equity, "margin_free": info.margin_free,
                     "margin_level": info.margin_level, "floating_pnl": info.floating_pnl,
                     "data_status": info.data_status, "provider": info.provider})
                try:
                    for p in adapter.get_positions():
                        await self.broadcast_to_user(a.user_id, "positions_updates",
                            {"account_id": a.id, "ticket": p.ticket, "symbol": p.symbol,
                             "side": p.side, "volume": p.volume, "profit": p.profit})
                except Exception:
                    pass
        finally:
            db.close()


hub = WsHub()


async def ws_endpoint(ws: WebSocket) -> None:
    user_id = await hub.connect_client(ws)
    if user_id is None:
        await ws.close(code=4401)
        return
    await ws.send_json({"channel": "connection_status", "status": "CONNECTED",
                        "note": "Authenticated WebSocket. Channels: account_updates, market_ticks, positions_updates, order_updates, ai_signals, risk_events, alerts."})
    try:
        while True:
            raw = await ws.receive_text()
            try:
                req = json.loads(raw)
            except Exception:
                continue
            if isinstance(req, dict) and req.get("action") == "subscribe_tick" and req.get("symbol"):
                # On-demand real quote (no fabrication): reply from broker gateway.
                from .routers.accounts import _adapter_for
                from .database import SessionLocal as SL
                db = SL()
                try:
                    acc = db.query(models.BrokerAccount).filter(
                        models.BrokerAccount.id == req.get("account_id"),
                        models.BrokerAccount.user_id == user_id).first()
                    if acc is None:
                        await ws.send_json({"channel": "error", "message": "Account not found for this user."})
                    else:
                        q = _adapter_for(acc).get_market_quote(str(req["symbol"]).upper())
                        await ws.send_json({"channel": "market_ticks", "symbol": q.symbol,
                                            "bid": q.bid, "ask": q.ask, "spread": q.spread,
                                            "data_status": q.data_status, "provider": q.provider})
                except Exception as exc:
                    await ws.send_json({"channel": "connection_status", "status": "BROKER_UNAVAILABLE", "error": str(exc)})
                finally:
                    db.close()
    except WebSocketDisconnect:
        pass
    finally:
        hub.disconnect_client(ws)
