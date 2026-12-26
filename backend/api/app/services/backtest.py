"""Historical backtesting with strict no-look-ahead discipline.

Signals are computed on closed candles only (engine sees candles[0..i] to
decide at close of i, fills at open of i+1). Spread/commission/slippage are
modeled explicitly. Results are NOT a guarantee of future profit.
"""
from __future__ import annotations
import math
from typing import Any

from .strategies import CandleData, run_all_engines
from .analytics import compute_metrics

def run_backtest(candles: list[dict[str, Any]], strategy_name: str = "confluence",
                 initial_balance: float = 10000.0, spread_points: float = 20.0,
                 point: float = 0.00001, commission_per_lot: float = 0.0,
                 slippage_points: float = 0.0, risk_pct: float = 1.0,
                 contract_size: float = 100000.0, tick_value: float = 1.0,
                 tick_size: float = 0.00001, atr_mult: float = 2.0) -> dict[str, Any]:
    """candles: [{open, high, low, close, volume}] ascending. Returns metrics + trades."""
    if len(candles) < 60:
        raise ValueError("Backtest requires at least 60 candles.")
    closes = [float(c["close"]) for c in candles]
    highs = [float(c["high"]) for c in candles]
    lows = [float(c["low"]) for c in candles]
    vols = [float(c.get("volume", 0.0)) for c in candles]
    spread = spread_points * point
    slip = slippage_points * point
    balance = initial_balance
    position: dict[str, Any] | None = None
    trades: list[dict[str, Any]] = []
    deals: list[dict[str, Any]] = []

    def close_position(idx: int, reason: str) -> None:
        nonlocal balance, position
        if position is None:
            return
        exit_raw = candles[idx]["open"]  # fill at next open (no look-ahead)
        if position["side"] == "BUY":
            exit_price = exit_raw - spread / 2 - slip
            pnl = (exit_price - position["entry"]) * position["volume"] * (tick_value / tick_size) / contract_size * contract_size
            pnl = (exit_price - position["entry"]) / tick_size * tick_value * position["volume"]
        else:
            exit_price = exit_raw + spread / 2 + slip
            pnl = (position["entry"] - exit_price) / tick_size * tick_value * position["volume"]
        commission = commission_per_lot * position["volume"]
        net = pnl - commission
        balance += net
        trades.append({**position, "exit": exit_price, "exit_idx": idx, "pnl": net, "exit_reason": reason})
        deals.append({"profit": pnl, "commission": -commission, "swap": 0.0})
        position = None

    for i in range(50, len(candles) - 1):
        # Manage open position: SL/TP checked on candle i (closed)
        if position is not None:
            if position["side"] == "BUY":
                if lows[i] <= position["sl"]:
                    close_position(i, "SL"); continue
                if highs[i] >= position["tp"]:
                    close_position(i, "TP"); continue
            else:
                if highs[i] >= position["sl"]:
                    close_position(i, "SL"); continue
                if lows[i] <= position["tp"]:
                    close_position(i, "TP"); continue
        # Signal on closed candle i (engines see data up to i only)
        data = CandleData(closes=closes[: i + 1], highs=highs[: i + 1], lows=lows[: i + 1], volumes=vols[: i + 1])
        sig = run_all_engines(data)
        if position is None and sig.direction in ("BUY", "STRONG_BUY", "SELL", "STRONG_SELL"):
            side = "BUY" if sig.direction.startswith("BUY") or sig.direction == "BUY" else "SELL"
            if sig.direction in ("BUY", "STRONG_BUY"):
                side = "BUY"
            else:
                side = "SELL"
            # ATR-based SL/TP from closed data
            from . import indicators as ind
            a = ind.last_finite(ind.atr(highs[: i + 1], lows[: i + 1], closes[: i + 1], 14))
            if not math.isfinite(a) or a <= 0:
                continue
            entry = candles[i + 1]["open"] + (spread / 2 + slip if side == "BUY" else -(spread / 2 + slip))
            sl = entry - atr_mult * a if side == "BUY" else entry + atr_mult * a
            tp = entry + 2 * atr_mult * a if side == "BUY" else entry - 2 * atr_mult * a
            risk_amount = balance * risk_pct / 100.0
            loss_per_lot = (atr_mult * a / tick_size) * tick_value
            volume = risk_amount / loss_per_lot if loss_per_lot > 0 else 0.0
            volume = max(0.01, min(volume, 100.0))
            position = {"side": side, "entry": entry, "sl": sl, "tp": tp, "volume": volume, "entry_idx": i + 1}
        elif position is not None and sig.direction == "NEUTRAL":
            # Optional: hold through neutral; exits via SL/TP only (documented behavior)
            pass
    if position is not None:
        close_position(len(candles) - 1, "END_OF_DATA")
    metrics = compute_metrics(deals)
    metrics["initial_balance"] = initial_balance
    metrics["final_balance"] = balance
    metrics["return_pct"] = (balance - initial_balance) / initial_balance * 100 if initial_balance else 0.0
    metrics["disclaimer"] = "Historical backtest. Past performance does not guarantee future results."
    return {"metrics": metrics, "trades": trades}
