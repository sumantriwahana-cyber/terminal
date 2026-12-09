from __future__ import annotations

import logging
import math
import time
from dataclasses import dataclass, asdict
from threading import Lock
from typing import Any, Protocol

from .config import GatewayConfig, sanitize_symbol, sanitize_timeframe, sanitize_ticket
from .upstream_feed import compute_market_session, fetch_upstream_candles, fetch_upstream_tick
from .validator import MarketDataValidator, ValidatedCandle, ValidatedTick


logger = logging.getLogger("mt5_gateway.adapter")

try:
    import MetaTrader5 as _native_mt5  # type: ignore
except ImportError:
    _native_mt5 = None


# Standard MT5 constants (defined explicitly so tests and non-Windows environments remain deterministic)
TRADE_RETCODE_PLACED = 10008
TRADE_RETCODE_DONE = 10009
ACCOUNT_TRADE_MODE_DEMO = 0
ACCOUNT_TRADE_MODE_CONTEST = 1
ACCOUNT_TRADE_MODE_REAL = 2
ORDER_TYPE_BUY = 0
ORDER_TYPE_SELL = 1
ORDER_TYPE_BUY_LIMIT = 2
ORDER_TYPE_SELL_LIMIT = 3
ORDER_TYPE_BUY_STOP = 4
ORDER_TYPE_SELL_STOP = 5
TRADE_ACTION_DEAL = 1
TRADE_ACTION_PENDING = 5
TRADE_ACTION_SLTP = 6


class Mt5SdkProtocol(Protocol):
    def initialize(self, *args: Any, **kwargs: Any) -> bool: ...
    def login(self, login: int, password: str = ..., server: str = ...) -> bool: ...
    def shutdown(self) -> None: ...
    def last_error(self) -> tuple[int, str]: ...
    def terminal_info(self) -> Any: ...
    def account_info(self) -> Any: ...
    def symbol_select(self, symbol: str, enable: bool = True) -> bool: ...
    def symbol_info_tick(self, symbol: str) -> Any: ...
    def copy_rates_from_pos(self, symbol: str, timeframe: int, start_pos: int, count: int) -> Any: ...
    def positions_get(self, **kwargs: Any) -> Any: ...
    def orders_get(self, **kwargs: Any) -> Any: ...
    def order_send(self, request: dict[str, Any]) -> Any: ...


@dataclass
class AdapterConnectionHealth:
    mt5_sdk_available: bool
    connected: bool
    state: str  # DISCONNECTED, CONNECTING, CONNECTED, RECONNECTING, FAILOVER_ACTIVE, ERROR
    account_mode: str  # DEMO or LIVE
    reconnect_attempts: int = 0
    last_heartbeat_ms: int = 0
    heartbeat_age_ms: int = 0
    last_error: str | None = None

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


class Mt5GatewayError(RuntimeError):
    def __init__(self, message: str, status_code: int = 503, code: str = "MT5_ERROR") -> None:
        super().__init__(message)
        self.status_code = status_code
        self.code = code


class Mt5GatewayAdapter:
    """
    Production MetaTrader 5 Python Gateway Adapter with:
    - Native MetaTrader5 IPC connection (plus optional upstream live feed failover for market data only)
    - Exponential-backoff automatic reconnection
    - Heartbeat monitoring of MT5 terminal_info().connected
    - Strict DEMO vs LIVE account trade_mode verification
    - Full MarketDataValidator integration on all ticks and OHLC candles
    - Broker-confirmed order execution (never fakes order fills)
    """

    def __init__(
        self,
        config: GatewayConfig,
        validator: MarketDataValidator | None = None,
        sdk: Mt5SdkProtocol | None = None,
    ) -> None:
        self.config = config
        self.validator = validator or MarketDataValidator(
            max_spread_pct=config.max_spread_pct,
            max_tick_jump_pct=config.max_tick_jump_pct,
        )
        self._sdk: Any = sdk if sdk is not None else _native_mt5
        self._lock = Lock()
        self._connected = False
        self._requested_mode = "DEMO"
        self._reconnect_attempts = 0
        self._next_reconnect_after = 0.0
        self._last_heartbeat_ms = 0
        self._last_error: str | None = None
        self._state = "DISCONNECTED"

    @property
    def sdk_available(self) -> bool:
        return self._sdk is not None

    def _map_timeframe(self, timeframe: str) -> int:
        tf = sanitize_timeframe(timeframe)
        if self._sdk is not None and hasattr(self._sdk, f"TIMEFRAME_{tf}"):
            return int(getattr(self._sdk, f"TIMEFRAME_{tf}"))
        fallback_minutes = {
            "M1": 1,
            "M5": 5,
            "M15": 15,
            "M30": 30,
            "H1": 16385,
            "H4": 16388,
            "D1": 16408,
            "W1": 32769,
            "MN1": 49153,
        }
        return fallback_minutes[tf]

    def connect(self, login: str = "", mode: str = "DEMO") -> dict[str, Any]:
        req_mode = mode.strip().upper()
        if req_mode not in ("DEMO", "LIVE"):
            raise Mt5GatewayError(f"Invalid trading mode: {mode}", status_code=400, code="INVALID_MODE")

        with self._lock:
            self._requested_mode = req_mode
            self._state = "CONNECTING"

        if self._sdk is None:
            if req_mode == "LIVE":
                with self._lock:
                    self._connected = False
                    self._state = "ERROR"
                    self._last_error = "Native MetaTrader5 terminal SDK is required for LIVE trading."
                raise Mt5GatewayError(
                    "MetaTrader5 Python package/terminal is unavailable on this host. LIVE execution is disabled.",
                    status_code=503,
                    code="MT5_TERMINAL_OFFLINE",
                )
            if self.config.allow_upstream_market_feed:
                with self._lock:
                    self._connected = False
                    self._state = "FAILOVER_ACTIVE"
                    self._last_heartbeat_ms = int(time.time() * 1000)
                    self._last_error = "MT5 terminal offline; upstream market data failover active (orders disabled)."
                return {
                    "connected": False,
                    "broker_name": "MT5 Offline (Market Data Failover)",
                    "login": login or "OFFLINE",
                    "mode": "DEMO",
                    "currency": "USD",
                    "balance": 0.0,
                    "equity": 0.0,
                    "margin": 0.0,
                    "margin_free": 0.0,
                    "margin_level": 0.0,
                    "leverage": 100,
                }
            raise Mt5GatewayError("MetaTrader5 SDK unavailable", status_code=503, code="MT5_SDK_UNAVAILABLE")

        return self._connect_native_mt5(login=login, requested_mode=req_mode)

    def _connect_native_mt5(self, login: str, requested_mode: str) -> dict[str, Any]:
        init_kwargs: dict[str, Any] = {}
        if self.config.mt5_terminal_path:
            init_kwargs["path"] = self.config.mt5_terminal_path

        resolved_login = login.strip() or self.config.mt5_login
        if resolved_login and self.config.mt5_password and self.config.mt5_server:
            try:
                init_kwargs["login"] = int(resolved_login)
            except ValueError:
                raise Mt5GatewayError("MT5 login must be numeric.", status_code=400, code="INVALID_LOGIN")
            init_kwargs["password"] = self.config.mt5_password
            init_kwargs["server"] = self.config.mt5_server

        ok = self._sdk.initialize(**init_kwargs) if init_kwargs else self._sdk.initialize()
        if not ok:
            err = self._sdk.last_error()
            with self._lock:
                self._connected = False
                self._state = "ERROR"
                self._last_error = f"MT5 initialize failed: {err}"
            raise Mt5GatewayError(self._last_error, status_code=503, code="MT5_INIT_FAILED")

        acct = self._sdk.account_info()
        if acct is None:
            self._sdk.shutdown()
            with self._lock:
                self._connected = False
                self._state = "ERROR"
                self._last_error = "MT5 account_info() returned None."
            raise Mt5GatewayError(self._last_error, status_code=503, code="MT5_ACCOUNT_UNAVAILABLE")

        # Strict isolation between DEMO and LIVE accounts
        trade_mode = getattr(acct, "trade_mode", ACCOUNT_TRADE_MODE_DEMO)
        is_real_account = trade_mode == ACCOUNT_TRADE_MODE_REAL
        if requested_mode == "LIVE" and not is_real_account:
            self._sdk.shutdown()
            with self._lock:
                self._connected = False
                self._state = "ERROR"
                self._last_error = "Safety Block: Requested LIVE mode on a DEMO/CONTEST MT5 account."
            raise Mt5GatewayError(self._last_error, status_code=403, code="MODE_MISMATCH_DEMO_AS_LIVE")

        if requested_mode == "DEMO" and is_real_account:
            self._sdk.shutdown()
            with self._lock:
                self._connected = False
                self._state = "ERROR"
                self._last_error = "Safety Block: Requested DEMO mode on a REAL-MONEY MT5 account."
            raise Mt5GatewayError(self._last_error, status_code=403, code="MODE_MISMATCH_LIVE_AS_DEMO")

        with self._lock:
            self._connected = True
            self._state = "CONNECTED"
            self._reconnect_attempts = 0
            self._next_reconnect_after = 0.0
            self._last_heartbeat_ms = int(time.time() * 1000)
            self._last_error = None

        return self._format_account_info(acct)

    def disconnect(self) -> None:
        if self._sdk is not None and self._connected:
            try:
                self._sdk.shutdown()
            except Exception:
                pass
        with self._lock:
            self._connected = False
            self._state = "DISCONNECTED"
            self._reconnect_attempts = 0
            self._last_error = None

    def check_heartbeat_and_reconnect(self) -> AdapterConnectionHealth:
        """
        Called periodically by background monitor to verify MT5 IPC health and trigger
        exponential-backoff reconnection if the terminal link drops.
        """
        now_ms = int(time.time() * 1000)
        if self._sdk is None:
            with self._lock:
                age = (now_ms - self._last_heartbeat_ms) if self._last_heartbeat_ms > 0 else 0
                if self.config.allow_upstream_market_feed and self._state in ("FAILOVER_ACTIVE", "CONNECTED"):
                    self._last_heartbeat_ms = now_ms
                    age = 0
                return AdapterConnectionHealth(
                    mt5_sdk_available=False,
                    connected=False,
                    state=self._state,
                    account_mode=self._requested_mode,
                    reconnect_attempts=self._reconnect_attempts,
                    last_heartbeat_ms=self._last_heartbeat_ms,
                    heartbeat_age_ms=age,
                    last_error=self._last_error,
                )

        if self._state == "DISCONNECTED":
            return self.get_health_snapshot()

        term = None
        try:
            term = self._sdk.terminal_info()
        except Exception as exc:
            logger.warning("MT5 terminal_info probe error: %s", exc)

        is_up = bool(term is not None and getattr(term, "connected", True))
        if is_up:
            with self._lock:
                self._connected = True
                self._state = "CONNECTED"
                self._reconnect_attempts = 0
                self._last_heartbeat_ms = now_ms
                self._last_error = None
            return self.get_health_snapshot()

        # Terminal connection dropped — attempt exponential backoff reconnect
        now_sec = time.monotonic()
        with self._lock:
            self._connected = False
            self._state = "RECONNECTING"
            if now_sec < self._next_reconnect_after:
                return self.get_health_snapshot_locked(now_ms)
            self._reconnect_attempts += 1
            backoff = min(self.config.max_reconnect_backoff_sec, float(2 ** min(self._reconnect_attempts, 4)))
            self._next_reconnect_after = now_sec + backoff

        try:
            self._connect_native_mt5(login=self.config.mt5_login, requested_mode=self._requested_mode)
        except Mt5GatewayError as exc:
            with self._lock:
                self._last_error = str(exc)
                self._state = "FAILOVER_ACTIVE" if self.config.allow_upstream_market_feed else "RECONNECTING"
        return self.get_health_snapshot()

    def get_health_snapshot(self) -> AdapterConnectionHealth:
        with self._lock:
            return self.get_health_snapshot_locked(int(time.time() * 1000))

    def get_health_snapshot_locked(self, now_ms: int) -> AdapterConnectionHealth:
        age = (now_ms - self._last_heartbeat_ms) if self._last_heartbeat_ms > 0 else 0
        return AdapterConnectionHealth(
            mt5_sdk_available=self.sdk_available,
            connected=self._connected,
            state=self._state,
            account_mode=self._requested_mode,
            reconnect_attempts=self._reconnect_attempts,
            last_heartbeat_ms=self._last_heartbeat_ms,
            heartbeat_age_ms=age,
            last_error=self._last_error,
        )

    def get_account_info(self) -> dict[str, Any]:
        self._require_mt5_connected()
        acct = self._sdk.account_info()
        if acct is None:
            raise Mt5GatewayError("Unable to read MT5 account_info()", status_code=503, code="MT5_ACCOUNT_ERROR")
        return self._format_account_info(acct)

    def get_tick(self, symbol: str) -> ValidatedTick:
        sym = sanitize_symbol(symbol)
        if self._sdk is not None and self._connected:
            self._sdk.symbol_select(sym, True)
            raw = self._sdk.symbol_info_tick(sym)
            if raw is not None:
                bid = float(getattr(raw, "bid", 0.0))
                ask = float(getattr(raw, "ask", 0.0))
                last = float(getattr(raw, "last", 0.0)) or (bid + ask) / 2.0
                ts_ms = int(getattr(raw, "time_msc", 0) or (getattr(raw, "time", 0) * 1000))
                vol = float(getattr(raw, "volume", 0.0))
                real_vol = float(getattr(raw, "volume_real", vol))
                session, status = compute_market_session(sym)
                validated, reason = self.validator.validate_tick(
                    expected_symbol=sym,
                    symbol=sym,
                    bid=bid,
                    ask=ask,
                    last=last,
                    tick_volume=vol,
                    real_volume=real_vol,
                    timestamp_ms=ts_ms if ts_ms > 0 else int(time.time() * 1000),
                    provider="MetaTrader 5",
                    market_session=session,
                    market_status=status,
                )
                if validated is not None:
                    return validated
                if reason == "DUPLICATE_TICK":
                    with self.validator._lock:
                        cached = self.validator._last_ticks.get(sym)
                    if cached is not None:
                        return cached
                raise Mt5GatewayError(f"Tick rejected by validator: {reason}", status_code=502, code=reason or "INVALID_TICK")

        # Optional upstream live feed failover when MT5 terminal is unavailable
        if self.config.allow_upstream_market_feed:
            upstream = fetch_upstream_tick(sym)
            if upstream is not None:
                validated, reason = self.validator.validate_tick(
                    expected_symbol=sym,
                    symbol=upstream["symbol"],
                    bid=upstream["bid"],
                    ask=upstream["ask"],
                    last=upstream["last"],
                    tick_volume=upstream["tick_volume"],
                    real_volume=upstream["real_volume"],
                    timestamp_ms=upstream["timestamp_ms"],
                    provider=upstream["provider"],
                    market_session=upstream["market_session"],
                    market_status=upstream["market_status"],
                )
                if validated is not None:
                    return validated
                if reason == "DUPLICATE_TICK":
                    with self.validator._lock:
                        cached = self.validator._last_ticks.get(sym)
                    if cached is not None:
                        return cached

        raise Mt5GatewayError(f"No valid market tick available for {sym}", status_code=503, code="NO_TICK_DATA")

    def get_candles(self, symbol: str, timeframe: str, limit: int = 200) -> dict[str, Any]:
        sym = sanitize_symbol(symbol)
        tf = sanitize_timeframe(timeframe)
        safe_limit = max(10, min(500, int(limit)))

        if self._sdk is not None and self._connected:
            self._sdk.symbol_select(sym, True)
            rates = self._sdk.copy_rates_from_pos(sym, self._map_timeframe(tf), 0, safe_limit)
            if rates is not None and len(rates) > 0:
                raw_rows = [
                    {
                        "time": int(r["time"] if isinstance(r, dict) else r[0]) * 1000,
                        "open": float(r["open"] if isinstance(r, dict) else r[1]),
                        "high": float(r["high"] if isinstance(r, dict) else r[2]),
                        "low": float(r["low"] if isinstance(r, dict) else r[3]),
                        "close": float(r["close"] if isinstance(r, dict) else r[4]),
                        "volume": float(r["tick_volume"] if isinstance(r, dict) else r[5]),
                    }
                    for r in rates
                ]
                cleaned, gaps = self.validator.validate_candles(raw_rows, tf)
                return {
                    "symbol": sym,
                    "timeframe": tf,
                    "provider": "MetaTrader 5",
                    "missing_gaps": gaps,
                    "candles": [c.to_dict() for c in cleaned],
                }

        if self.config.allow_upstream_market_feed:
            raw_rows, provider = fetch_upstream_candles(sym, tf, safe_limit)
            cleaned, gaps = self.validator.validate_candles(raw_rows, tf)
            if cleaned:
                return {
                    "symbol": sym,
                    "timeframe": tf,
                    "provider": provider,
                    "missing_gaps": gaps,
                    "candles": [c.to_dict() for c in cleaned],
                }

        raise Mt5GatewayError(f"Unable to fetch candles for {sym} {tf}", status_code=503, code="NO_CANDLE_DATA")

    def get_positions(self) -> list[dict[str, Any]]:
        if self._sdk is None or not self._connected:
            return []
        raw_positions = self._sdk.positions_get() or ()
        out: list[dict[str, Any]] = []
        for p in raw_positions:
            p_type = getattr(p, "type", 0)
            out.append(
                {
                    "ticket": str(getattr(p, "ticket", "")),
                    "symbol": str(getattr(p, "symbol", "")),
                    "side": "SELL" if p_type == 1 else "BUY",
                    "volume": float(getattr(p, "volume", 0.0)),
                    "entry_price": float(getattr(p, "price_open", 0.0)),
                    "current_price": float(getattr(p, "price_current", 0.0)),
                    "sl": float(getattr(p, "sl", 0.0)),
                    "tp": float(getattr(p, "tp", 0.0)),
                    "profit": float(getattr(p, "profit", 0.0)),
                    "opened_at_ms": int(getattr(p, "time_msc", 0) or (getattr(p, "time", 0) * 1000)),
                }
            )
        return out

    def get_pending_orders(self) -> list[dict[str, Any]]:
        if self._sdk is None or not self._connected:
            return []
        raw_orders = self._sdk.orders_get() or ()
        out: list[dict[str, Any]] = []
        for o in raw_orders:
            out.append(
                {
                    "order_id": str(getattr(o, "ticket", "")),
                    "symbol": str(getattr(o, "symbol", "")),
                    "order_type": int(getattr(o, "type", 0)),
                    "volume": float(getattr(o, "volume_current", 0.0)),
                    "trigger_price": float(getattr(o, "price_open", 0.0)),
                    "sl": float(getattr(o, "sl", 0.0)),
                    "tp": float(getattr(o, "tp", 0.0)),
                }
            )
        return out

    def submit_order(
        self,
        symbol: str,
        side: str,
        order_type: str,
        volume: float,
        price: float | None = None,
        sl: float = 0.0,
        tp: float = 0.0,
        client_order_id: str = "",
    ) -> dict[str, Any]:
        self._require_mt5_connected()
        sym = sanitize_symbol(symbol)
        side_clean = side.strip().upper()
        type_clean = order_type.strip().upper()

        if side_clean not in ("BUY", "SELL"):
            raise Mt5GatewayError("Order side must be BUY or SELL", status_code=400, code="INVALID_SIDE")
        if not (math.isfinite(volume) and 0.0 < volume <= 10_000.0):
            raise Mt5GatewayError("Order volume out of bounds", status_code=400, code="INVALID_VOLUME")
        if not (math.isfinite(sl) and sl >= 0.0 and math.isfinite(tp) and tp >= 0.0):
            raise Mt5GatewayError("SL/TP must be non-negative finite numbers", status_code=400, code="INVALID_SL_TP")

        self._sdk.symbol_select(sym, True)
        tick = self._sdk.symbol_info_tick(sym)
        if tick is None:
            raise Mt5GatewayError(f"Symbol {sym} tick unavailable on MT5", status_code=503, code="SYMBOL_UNAVAILABLE")

        if type_clean == "MARKET":
            action = TRADE_ACTION_DEAL
            mt5_type = ORDER_TYPE_BUY if side_clean == "BUY" else ORDER_TYPE_SELL
            exec_price = float(getattr(tick, "ask", 0.0) if side_clean == "BUY" else getattr(tick, "bid", 0.0))
        elif type_clean in ("BUY_LIMIT", "SELL_LIMIT", "BUY_STOP", "SELL_STOP"):
            action = TRADE_ACTION_PENDING
            type_map = {
                "BUY_LIMIT": ORDER_TYPE_BUY_LIMIT,
                "SELL_LIMIT": ORDER_TYPE_SELL_LIMIT,
                "BUY_STOP": ORDER_TYPE_BUY_STOP,
                "SELL_STOP": ORDER_TYPE_SELL_STOP,
            }
            mt5_type = type_map[type_clean]
            if price is None or not math.isfinite(price) or price <= 0.0:
                raise Mt5GatewayError("Trigger price required for pending order", status_code=400, code="INVALID_PRICE")
            exec_price = float(price)
        else:
            raise Mt5GatewayError(f"Unsupported order_type: {order_type}", status_code=400, code="INVALID_ORDER_TYPE")

        mt5_req = {
            "action": action,
            "symbol": sym,
            "volume": float(volume),
            "type": mt5_type,
            "price": exec_price,
            "sl": float(sl),
            "tp": float(tp),
            "deviation": 20,
            "magic": 202608,
            "comment": (client_order_id or "QuantumAI")[:31],
        }
        result = self._sdk.order_send(mt5_req)
        if result is None:
            raise Mt5GatewayError(f"MT5 order_send returned None: {self._sdk.last_error()}", status_code=502, code="ORDER_SEND_FAILED")

        retcode = int(getattr(result, "retcode", -1))
        if retcode not in (TRADE_RETCODE_DONE, TRADE_RETCODE_PLACED):
            comment = str(getattr(result, "comment", "Broker rejected order"))
            raise Mt5GatewayError(
                f"MT5 rejected order (retcode={retcode}): {comment}",
                status_code=422,
                code=f"MT5_RETCODE_{retcode}",
            )

        return {
            "status": "CONFIRMED",
            "ticket": str(getattr(result, "order", "") or getattr(result, "deal", "")),
            "fill_price": float(getattr(result, "price", exec_price) or exec_price),
            "volume": float(getattr(result, "volume", volume) or volume),
            "retcode": retcode,
            "comment": str(getattr(result, "comment", "Confirmed")),
        }

    def modify_position_sl_tp(self, ticket: str, sl: float, tp: float) -> dict[str, Any]:
        self._require_mt5_connected()
        safe_ticket = sanitize_ticket(ticket)
        if not (math.isfinite(sl) and sl >= 0.0 and math.isfinite(tp) and tp >= 0.0):
            raise Mt5GatewayError("Invalid SL/TP values", status_code=400, code="INVALID_SL_TP")

        positions = self._sdk.positions_get(ticket=int(safe_ticket)) if safe_ticket.isdigit() else ()
        if not positions:
            raise Mt5GatewayError(f"Open position {safe_ticket} not found", status_code=404, code="POSITION_NOT_FOUND")
        pos = positions[0]
        req = {
            "action": TRADE_ACTION_SLTP,
            "position": int(getattr(pos, "ticket")),
            "symbol": getattr(pos, "symbol"),
            "sl": float(sl),
            "tp": float(tp),
        }
        res = self._sdk.order_send(req)
        if res is None or int(getattr(res, "retcode", -1)) != TRADE_RETCODE_DONE:
            ret = getattr(res, "retcode", -1) if res else -1
            raise Mt5GatewayError(f"Modify SL/TP rejected (retcode={ret})", status_code=422, code="MODIFY_REJECTED")
        return {"status": "MODIFIED", "ticket": safe_ticket, "sl": float(sl), "tp": float(tp)}

    def close_position(self, ticket: str, fraction: float = 1.0, reason: str = "MANUAL_CLOSE") -> dict[str, Any]:
        self._require_mt5_connected()
        safe_ticket = sanitize_ticket(ticket)
        safe_fraction = max(0.05, min(1.0, float(fraction)))
        positions = self._sdk.positions_get(ticket=int(safe_ticket)) if safe_ticket.isdigit() else ()
        if not positions:
            raise Mt5GatewayError(f"Open position {safe_ticket} not found", status_code=404, code="POSITION_NOT_FOUND")

        pos = positions[0]
        sym = str(getattr(pos, "symbol"))
        pos_vol = float(getattr(pos, "volume"))
        pos_type = int(getattr(pos, "type", 0))
        entry_price = float(getattr(pos, "price_open", 0.0))
        sl = float(getattr(pos, "sl", 0.0))
        tp = float(getattr(pos, "tp", 0.0))
        opened_at_ms = int(getattr(pos, "time_msc", 0) or (getattr(pos, "time", 0) * 1000))
        profit = float(getattr(pos, "profit", 0.0))

        close_vol = round(pos_vol * safe_fraction, 4)
        if close_vol <= 0.0:
            close_vol = pos_vol

        tick = self._sdk.symbol_info_tick(sym)
        if tick is None:
            raise Mt5GatewayError(f"No live quote to close {sym}", status_code=503, code="NO_TICK_DATA")

        # Closing BUY requires SELL at Bid; closing SELL requires BUY at Ask
        close_type = ORDER_TYPE_SELL if pos_type == 0 else ORDER_TYPE_BUY
        close_price = float(getattr(tick, "bid") if pos_type == 0 else getattr(tick, "ask"))
        req = {
            "action": TRADE_ACTION_DEAL,
            "symbol": sym,
            "volume": close_vol,
            "type": close_type,
            "position": int(getattr(pos, "ticket")),
            "price": close_price,
            "deviation": 20,
            "magic": 202608,
            "comment": reason[:31],
        }
        res = self._sdk.order_send(req)
        if res is None or int(getattr(res, "retcode", -1)) != TRADE_RETCODE_DONE:
            ret = getattr(res, "retcode", -1) if res else -1
            raise Mt5GatewayError(f"Close rejected by broker (retcode={ret})", status_code=422, code="CLOSE_REJECTED")

        fill = float(getattr(res, "price", close_price) or close_price)
        return {
            "status": "CLOSED",
            "ticket": safe_ticket,
            "symbol": sym,
            "side": "SELL" if pos_type == 1 else "BUY",
            "volume": close_vol,
            "entry_price": entry_price,
            "exit_price": fill,
            "sl": sl,
            "tp": tp,
            "realized_pnl": profit * safe_fraction,
            "commission": 0.0,
            "opened_at_ms": opened_at_ms,
        }

    def _require_mt5_connected(self) -> None:
        if self._sdk is None or not self._connected:
            raise Mt5GatewayError(
                "MT5 terminal is not connected. Broker order & account endpoints require an active MT5 session.",
                status_code=503,
                code="MT5_NOT_CONNECTED",
            )

    @staticmethod
    def _format_account_info(acct: Any) -> dict[str, Any]:
        balance = float(getattr(acct, "balance", 0.0))
        equity = float(getattr(acct, "equity", balance))
        margin = float(getattr(acct, "margin", 0.0))
        margin_free = float(getattr(acct, "margin_free", max(0.0, equity - margin)))
        return {
            "connected": True,
            "broker_name": str(getattr(acct, "company", "MetaTrader 5")),
            "login": str(getattr(acct, "login", "MT5")),
            "currency": str(getattr(acct, "currency", "USD")),
            "balance": balance,
            "equity": equity,
            "margin": margin,
            "margin_free": margin_free,
            "margin_level": float(getattr(acct, "margin_level", 0.0)),
            "leverage": int(getattr(acct, "leverage", 100)),
            "daily_pnl": float(getattr(acct, "profit", 0.0)),
            "realized_pnl": 0.0,
        }
