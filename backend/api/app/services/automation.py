"""Autonomous trading loop (FULL_AUTO requires explicit activation).

Safety invariants:
- Operates only on closed candles; one evaluation per candle close per symbol.
- Per-account+symbol in-flight lock prevents duplicate orders.
- Processed signal (account, symbol, candle_time) is remembered: the same
  signal can never open twice (no reconnect duplicates).
- Every candidate order passes through services.execution.submit_order,
  i.e. the independent risk engine has final veto.
- Emergency stop / pause / stop halt the loop immediately; nothing here
  claims a position is closed unless the broker confirmed it.
"""
from __future__ import annotations
import asyncio
import logging
import threading
import time
import uuid
from datetime import datetime, timezone

log = logging.getLogger("quantum.automation")

_locks: dict[str, threading.Lock] = {}
_locks_guard = threading.Lock()
_processed: set[str] = set()
_tasks: dict[str, asyncio.Task] = {}


def _lock_for(account_id: str, symbol: str) -> threading.Lock:
    key = f"{account_id}:{symbol}"
    with _locks_guard:
        if key not in _locks:
            _locks[key] = threading.Lock()
        return _locks[key]


def signal_key(account_id: str, symbol: str, candle_time: int) -> str:
    return f"{account_id}:{symbol}:{candle_time}"


async def run_once(db_factory, account_id: str, symbol: str, timeframe: str = "M15") -> dict:
    """One autonomous evaluation. Returns a status dict (never raises)."""
    from .. import models
    from ..routers.market import candles as fetch_candles_router
    from ..routers.accounts import _adapter_for, resolve_symbol
    from ..services.strategies import CandleData, run_all_engines
    from ..services.execution import submit_order

    lock = _lock_for(account_id, symbol)
    if not lock.acquire(blocking=False):
        return {"status": "SKIPPED", "reason": "Evaluation already in flight for this account+symbol."}
    try:
        db = db_factory()
        try:
            account = db.query(models.BrokerAccount).filter(models.BrokerAccount.id == account_id).first()
            if account is None:
                return {"status": "ERROR", "reason": "Account not found."}
            st = account.settings
            if st is None or not st.automation_enabled or st.automation_paused or st.emergency_stop:
                return {"status": "SKIPPED", "reason": "Automation disabled, paused, or emergency-stopped."}
            if account.trading_mode != "FULL_AUTO":
                return {"status": "SKIPPED", "reason": f"Trading mode is {account.trading_mode}; FULL_AUTO required."}
            broker_symbol = resolve_symbol(db, account, symbol)
            adapter = _adapter_for(account)
            raw = adapter.get_candles(broker_symbol, timeframe, 300)
            closed = raw[:-1] if len(raw) > 1 else raw  # exclude forming candle
            if len(closed) < 50:
                return {"status": "SKIPPED", "reason": "Insufficient closed candles."}
            last_time = int(closed[-1].get("time", closed[-1].get("timestamp_ms", 0)))
            key = signal_key(account_id, symbol, last_time)
            if key in _processed:
                return {"status": "SKIPPED", "reason": "Signal for this closed candle already processed."}
            _processed.add(key)

            cd = CandleData(closes=[float(c["close"]) for c in closed],
                            highs=[float(c["high"]) for c in closed],
                            lows=[float(c["low"]) for c in closed],
                            volumes=[float(c.get("volume", c.get("tick_volume", 0))) for c in closed])
            weights = None
            if st.strategy_config and isinstance(st.strategy_config.get("engine_weights"), dict):
                weights = st.strategy_config["engine_weights"]
            sig = run_all_engines(cd, weights)
            if sig.direction not in ("BUY", "STRONG_BUY", "SELL", "STRONG_SELL"):
                return {"status": "NO_SIGNAL", "direction": sig.direction, "score": sig.score}

            from ..services import indicators as ind
            atr = ind.last_finite(ind.atr(cd.highs, cd.lows, cd.closes, 14))
            if not (atr == atr and atr > 0):
                return {"status": "SKIPPED", "reason": "ATR unavailable."}
            price = cd.closes[-1]
            side = "BUY" if sig.direction in ("BUY", "STRONG_BUY") else "SELL"
            sl = price - 2 * atr if side == "BUY" else price + 2 * atr
            tp = price + 3 * atr if side == "BUY" else price - 3 * atr

            from .. import schemas
            req = schemas.OrderRequestIn(
                account_id=account_id, symbol=symbol, side=side, order_type="MARKET",
                volume=0.0, sl=round(sl, 5), tp=round(tp, 5),
                idempotency_key=f"auto-{uuid.uuid4().hex[:24]}",
                source="AUTO", strategy_name="quantum_confluence")
            # volume=0 means: risk engine computes lot from risk % (see execution.submit_order)
            order = submit_order(db, account, adapter, req, account.user_id)
            return {"status": order.status, "order_id": order.id, "direction": sig.direction,
                    "score": sig.score, "broker_ticket": order.broker_order_id,
                    "error": order.error_message}
        finally:
            db.close()
    except Exception as exc:
        log.exception("automation evaluation failed for %s %s", account_id, symbol)
        return {"status": "ERROR", "reason": str(exc)}
    finally:
        lock.release()


async def _loop(db_factory, account_id: str, symbols: list[str], timeframe: str, interval_sec: int = 30) -> None:
    while True:
        for sym in symbols:
            await run_once(db_factory, account_id, sym, timeframe)
        await asyncio.sleep(interval_sec)


def start_loop(db_factory, account_id: str, symbols: list[str], timeframe: str = "M15") -> bool:
    if account_id in _tasks and not _tasks[account_id].done():
        return False
    _tasks[account_id] = asyncio.get_event_loop().create_task(_loop(db_factory, account_id, symbols, timeframe))
    return True


def stop_loop(account_id: str) -> bool:
    task = _tasks.pop(account_id, None)
    if task:
        task.cancel()
        return True
    return False
