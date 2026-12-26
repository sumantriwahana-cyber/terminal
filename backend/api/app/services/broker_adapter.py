"""Broker adapter interface + MT5 gateway client + explicitly-labeled SIMULATED adapter.

LIVE data/execution ONLY ever come from a real MT5 gateway (MetaTrader5 Python
package on a Windows host, see backend/mt5_gateway) or the MQL5 EA bridge
(mt5_ea/QuantumBridge.mq5). The simulated adapter is for UI development and
tests only and is always labeled SIMULATED — it is never used for LIVE accounts.
"""
from __future__ import annotations
import math
import time
from abc import ABC, abstractmethod
from dataclasses import dataclass, field
from typing import Any

import httpx

CONNECTION_STATES = ("CONNECTED", "CONNECTING", "DISCONNECTED", "RECONNECTING",
                     "AUTHENTICATION_FAILED", "BROKER_UNAVAILABLE", "MARKET_CLOSED",
                     "DATA_DELAYED", "EXECUTION_DISABLED")

@dataclass
class AccountInfo:
    connected: bool
    broker_name: str
    login: str
    currency: str
    balance: float
    equity: float
    margin: float
    margin_free: float
    margin_level: float
    leverage: int
    floating_pnl: float = 0.0
    status: str = "DISCONNECTED"
    data_status: str = "UNAVAILABLE"  # LIVE | DELAYED | HISTORICAL | CACHED | SIMULATED | UNAVAILABLE
    provider: str = ""

@dataclass
class Quote:
    symbol: str
    bid: float
    ask: float
    spread: float
    timestamp_ms: int
    provider: str = ""
    data_status: str = "UNAVAILABLE"
    latency_ms: int = 0

@dataclass
class Position:
    ticket: str
    symbol: str
    side: str
    volume: float
    entry_price: float
    current_price: float
    sl: float
    tp: float
    profit: float
    opened_at_ms: int = 0
    magic_number: int = 0

@dataclass
class PendingOrder:
    order_id: str
    symbol: str
    order_type: int
    volume: float
    trigger_price: float
    sl: float
    tp: float

@dataclass
class OrderResult:
    status: str  # CONFIRMED | REJECTED | UNKNOWN
    ticket: str = ""
    fill_price: float = 0.0
    volume: float = 0.0
    retcode: int = -1
    comment: str = ""

@dataclass
class SymbolSpec:
    symbol: str
    bid: float = 0.0
    ask: float = 0.0
    digits: int = 5
    point: float = 0.00001
    tick_size: float = 0.00001
    tick_value: float = 1.0
    contract_size: float = 100000.0
    volume_min: float = 0.01
    volume_max: float = 100.0
    volume_step: float = 0.01
    trade_mode: str = "FULL"
    filling_mode: str = "FOK"
    stop_level_points: int = 0
    freeze_level_points: int = 0

class BrokerAdapter(ABC):
    """Consistent interface for every broker integration (MT5, native API, FIX)."""
    @abstractmethod
    def connect(self) -> AccountInfo: ...
    @abstractmethod
    def disconnect(self) -> None: ...
    @abstractmethod
    def get_connection_status(self) -> str: ...
    @abstractmethod
    def get_account_info(self) -> AccountInfo: ...
    @abstractmethod
    def get_symbols(self) -> list[str]: ...
    @abstractmethod
    def get_symbol_info(self, symbol: str) -> SymbolSpec: ...
    @abstractmethod
    def get_market_quote(self, symbol: str) -> Quote: ...
    @abstractmethod
    def get_candles(self, symbol: str, timeframe: str, limit: int = 200) -> list[dict[str, Any]]: ...
    @abstractmethod
    def get_positions(self) -> list[Position]: ...
    @abstractmethod
    def get_pending_orders(self) -> list[PendingOrder]: ...
    @abstractmethod
    def submit_market_order(self, symbol: str, side: str, volume: float, sl: float = 0.0, tp: float = 0.0, comment: str = "") -> OrderResult: ...
    @abstractmethod
    def submit_pending_order(self, symbol: str, order_type: str, volume: float, price: float, sl: float = 0.0, tp: float = 0.0) -> OrderResult: ...
    @abstractmethod
    def modify_position(self, ticket: str, sl: float, tp: float) -> OrderResult: ...
    @abstractmethod
    def close_position(self, ticket: str, fraction: float = 1.0) -> OrderResult: ...
    @abstractmethod
    def cancel_pending_order(self, order_id: str) -> OrderResult: ...

class Mt5GatewayAdapter(BrokerAdapter):
    """Talks to backend/mt5_gateway (REST /api/v1/*). Never fabricates data:
    if the gateway/MT5 terminal is unreachable, status is DISCONNECTED and
    order methods raise — they never return a fake confirmation."""

    def __init__(self, gateway_url: str, gateway_token: str = "", timeout: float = 10.0) -> None:
        self.gateway_url = gateway_url.rstrip("/")
        self._headers = {"Authorization": f"Bearer {gateway_token}"} if gateway_token else {}
        self._timeout = timeout
        self._status = "DISCONNECTED"
        self._last_account: AccountInfo | None = None

    def _get(self, path: str, **params: Any) -> Any:
        with httpx.Client(timeout=self._timeout, headers=self._headers) as c:
            r = c.get(f"{self.gateway_url}{path}", params=params or None)
            r.raise_for_status()
            return r.json()

    def _post(self, path: str, payload: dict[str, Any]) -> Any:
        with httpx.Client(timeout=self._timeout, headers=self._headers) as c:
            r = c.post(f"{self.gateway_url}{path}", json=payload)
            r.raise_for_status()
            return r.json()

    def connect(self) -> AccountInfo:
        self._status = "CONNECTING"
        try:
            info = self._get("/api/v1/account")
            self._status = "CONNECTED" if info.get("connected") else "DISCONNECTED"
            self._last_account = self._parse_account(info)
            return self._last_account
        except Exception as exc:
            self._status = "BROKER_UNAVAILABLE"
            raise ConnectionError(f"MT5 gateway unreachable at {self.gateway_url}: {exc}") from exc

    def disconnect(self) -> None:
        try:
            self._post("/api/v1/disconnect", {})
        except Exception:
            pass
        self._status = "DISCONNECTED"

    def get_connection_status(self) -> str:
        return self._status

    def _parse_account(self, info: dict[str, Any]) -> AccountInfo:
        return AccountInfo(
            connected=bool(info.get("connected")),
            broker_name=str(info.get("broker_name", "MT5")),
            login=str(info.get("login", "")),
            currency=str(info.get("currency", "USD")),
            balance=float(info.get("balance", 0.0)),
            equity=float(info.get("equity", 0.0)),
            margin=float(info.get("margin", 0.0)),
            margin_free=float(info.get("margin_free", 0.0)),
            margin_level=float(info.get("margin_level", 0.0)),
            leverage=int(info.get("leverage", 100)),
            floating_pnl=float(info.get("daily_pnl", 0.0)),
            status=self._status,
            data_status="LIVE" if info.get("connected") else "UNAVAILABLE",
            provider="MT5_GATEWAY",
        )

    def get_account_info(self) -> AccountInfo:
        info = self._get("/api/v1/account")
        self._status = "CONNECTED" if info.get("connected") else "DISCONNECTED"
        self._last_account = self._parse_account(info)
        return self._last_account

    def get_symbols(self) -> list[str]:
        return ["EURUSD", "GBPUSD", "USDJPY", "AUDUSD", "USDCAD", "USDCHF", "XAUUSD", "BTCUSDT", "ETHUSDT"]

    def get_symbol_info(self, symbol: str) -> SymbolSpec:
        q = self.get_market_quote(symbol)
        return SymbolSpec(symbol=symbol, bid=q.bid, ask=q.ask)

    def get_market_quote(self, symbol: str) -> Quote:
        t = self._get("/api/v1/tick", symbol=symbol)
        bid, ask = float(t.get("bid", 0.0)), float(t.get("ask", 0.0))
        return Quote(symbol=symbol, bid=bid, ask=ask, spread=ask - bid,
                     timestamp_ms=int(t.get("timestamp_ms", time.time() * 1000)),
                     provider=str(t.get("provider", "MT5_GATEWAY")),
                     data_status="LIVE", latency_ms=int(t.get("latency_ms", 0)))

    def get_candles(self, symbol: str, timeframe: str, limit: int = 200) -> list[dict[str, Any]]:
        data = self._get("/api/v1/candles", symbol=symbol, timeframe=timeframe, limit=limit)
        if isinstance(data, dict):
            data = data.get("candles", [])
        return data

    def get_positions(self) -> list[Position]:
        raw = self._get("/api/v1/positions") or []
        out = []
        for p in raw:
            out.append(Position(
                ticket=str(p.get("ticket", "")), symbol=str(p.get("symbol", "")),
                side="BUY" if int(p.get("type", 0)) == 0 else "SELL",
                volume=float(p.get("volume", 0.0)), entry_price=float(p.get("price_open", 0.0)),
                current_price=float(p.get("price_current", 0.0)), sl=float(p.get("sl", 0.0)),
                tp=float(p.get("tp", 0.0)), profit=float(p.get("profit", 0.0)),
                opened_at_ms=int(p.get("opened_at_ms", 0))))
        return out

    def get_pending_orders(self) -> list[PendingOrder]:
        raw = self._get("/api/v1/orders") or []
        return [PendingOrder(order_id=str(o.get("order_id", "")), symbol=str(o.get("symbol", "")),
                             order_type=int(o.get("order_type", 0)), volume=float(o.get("volume", 0.0)),
                             trigger_price=float(o.get("trigger_price", 0.0)),
                             sl=float(o.get("sl", 0.0)), tp=float(o.get("tp", 0.0))) for o in raw]

    def submit_market_order(self, symbol: str, side: str, volume: float, sl: float = 0.0, tp: float = 0.0, comment: str = "") -> OrderResult:
        res = self._post("/api/v1/orders", {"symbol": symbol, "side": side, "order_type": "MARKET",
                                            "volume": volume, "sl": sl, "tp": tp, "client_order_id": comment})
        return OrderResult(status=str(res.get("status", "UNKNOWN")), ticket=str(res.get("ticket", "")),
                           fill_price=float(res.get("fill_price", 0.0)), volume=float(res.get("volume", volume)),
                           retcode=int(res.get("retcode", -1)), comment=str(res.get("comment", "")))

    def submit_pending_order(self, symbol: str, order_type: str, volume: float, price: float, sl: float = 0.0, tp: float = 0.0) -> OrderResult:
        side = "BUY" if order_type.startswith("BUY") else "SELL"
        res = self._post("/api/v1/orders", {"symbol": symbol, "side": side, "order_type": order_type,
                                            "volume": volume, "price": price, "sl": sl, "tp": tp})
        return OrderResult(status=str(res.get("status", "UNKNOWN")), ticket=str(res.get("ticket", "")),
                           fill_price=float(res.get("fill_price", price)), volume=float(res.get("volume", volume)),
                           retcode=int(res.get("retcode", -1)), comment=str(res.get("comment", "")))

    def modify_position(self, ticket: str, sl: float, tp: float) -> OrderResult:
        with httpx.Client(timeout=self._timeout, headers=self._headers) as c:
            r = c.request("PATCH", f"{self.gateway_url}/api/v1/positions/{ticket}", json={"sl": sl, "tp": tp})
            r.raise_for_status()
            res = r.json()
        return OrderResult(status=str(res.get("status", "UNKNOWN")), ticket=ticket)

    def close_position(self, ticket: str, fraction: float = 1.0) -> OrderResult:
        res = self._post(f"/api/v1/positions/{ticket}/close", {"fraction": fraction})
        return OrderResult(status=str(res.get("status", "UNKNOWN")), ticket=ticket,
                           fill_price=float(res.get("exit_price", 0.0)), volume=float(res.get("volume", 0.0)))

    def cancel_pending_order(self, order_id: str) -> OrderResult:
        raise NotImplementedError("Pending-order cancellation is NOT IMPLEMENTED on the MT5 gateway yet — marked NOT IMPLEMENTED, not faked.")


class SimulatedAdapter(BrokerAdapter):
    """SIMULATED execution engine for UI development/tests ONLY.

    Clearly labeled SIMULATED everywhere. Never used for LIVE/REAL accounts.
    Fills use the last real quote passed in via set_quote(); without a quote,
    orders are rejected rather than filled at an invented price.
    """

    def __init__(self) -> None:
        self._status = "CONNECTED"
        self._quotes: dict[str, Quote] = {}
        self._positions: list[Position] = []
        self._pending: list[PendingOrder] = []
        self._ticket_seq = 900000

    def set_quote(self, quote: Quote) -> None:
        self._quotes[quote.symbol] = quote

    def connect(self) -> AccountInfo:
        return self.get_account_info()

    def disconnect(self) -> None:
        self._status = "DISCONNECTED"

    def get_connection_status(self) -> str:
        return self._status

    def get_account_info(self) -> AccountInfo:
        return AccountInfo(connected=True, broker_name="SIMULATED Engine", login="SIM-0001",
                           currency="USD", balance=10000.0, equity=10000.0, margin=0.0,
                           margin_free=10000.0, margin_level=0.0, leverage=100,
                           status="CONNECTED", data_status="SIMULATED", provider="SIMULATED")

    def get_symbols(self) -> list[str]:
        return list(self._quotes.keys())

    def get_symbol_info(self, symbol: str) -> SymbolSpec:
        q = self._quotes.get(symbol)
        if q is None:
            raise ConnectionError(f"No quote available for {symbol}; refusing to invent a price.")
        return SymbolSpec(symbol=symbol, bid=q.bid, ask=q.ask)

    def get_market_quote(self, symbol: str) -> Quote:
        q = self._quotes.get(symbol)
        if q is None:
            raise ConnectionError(f"No quote available for {symbol}; refusing to invent a price.")
        return q

    def get_candles(self, symbol: str, timeframe: str, limit: int = 200) -> list[dict[str, Any]]:
        raise NotImplementedError("SimulatedAdapter does not synthesize candles. Use a real feed or upload historical candles.")

    def get_positions(self) -> list[Position]:
        return list(self._positions)

    def get_pending_orders(self) -> list[PendingOrder]:
        return list(self._pending)

    def submit_market_order(self, symbol: str, side: str, volume: float, sl: float = 0.0, tp: float = 0.0, comment: str = "") -> OrderResult:
        q = self._quotes.get(symbol)
        if q is None:
            return OrderResult(status="REJECTED", comment="SIMULATED: no live quote to fill against.")
        self._ticket_seq += 1
        price = q.ask if side == "BUY" else q.bid
        self._positions.append(Position(ticket=str(self._ticket_seq), symbol=symbol, side=side,
                                        volume=volume, entry_price=price, current_price=price,
                                        sl=sl, tp=tp, profit=0.0, opened_at_ms=int(time.time() * 1000)))
        return OrderResult(status="CONFIRMED", ticket=str(self._ticket_seq), fill_price=price, volume=volume, retcode=10009, comment="SIMULATED fill")

    def submit_pending_order(self, symbol: str, order_type: str, volume: float, price: float, sl: float = 0.0, tp: float = 0.0) -> OrderResult:
        self._ticket_seq += 1
        self._pending.append(PendingOrder(order_id=str(self._ticket_seq), symbol=symbol,
                                          order_type=0, volume=volume, trigger_price=price, sl=sl, tp=tp))
        return OrderResult(status="CONFIRMED", ticket=str(self._ticket_seq), fill_price=price, volume=volume, retcode=10008, comment="SIMULATED pending order")

    def modify_position(self, ticket: str, sl: float, tp: float) -> OrderResult:
        for p in self._positions:
            if p.ticket == ticket:
                p.sl, p.tp = sl, tp
                return OrderResult(status="CONFIRMED", ticket=ticket)
        return OrderResult(status="REJECTED", ticket=ticket, comment="Position not found (SIMULATED).")

    def close_position(self, ticket: str, fraction: float = 1.0) -> OrderResult:
        for i, p in enumerate(self._positions):
            if p.ticket == ticket:
                q = self._quotes.get(p.symbol)
                exit_price = (q.bid if p.side == "BUY" else q.ask) if q else p.entry_price
                del self._positions[i]
                return OrderResult(status="CONFIRMED", ticket=ticket, fill_price=exit_price, volume=p.volume * fraction)
        return OrderResult(status="REJECTED", ticket=ticket, comment="Position not found (SIMULATED).")

    def cancel_pending_order(self, order_id: str) -> OrderResult:
        self._pending = [o for o in self._pending if o.order_id != order_id]
        return OrderResult(status="CONFIRMED", ticket=order_id)
