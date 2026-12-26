"""Performance analytics computed ONLY from closed broker deals."""
from __future__ import annotations
import math
from typing import Any

def compute_metrics(deals: list[dict[str, Any]]) -> dict[str, Any]:
    """deals: [{profit, commission, swap, deal_time}] closed deals only."""
    if not deals:
        return {"total_trades": 0, "win_rate": 0.0, "profit_factor": 0.0, "net_profit": 0.0,
                "max_drawdown": 0.0, "sharpe": 0.0, "sortino": 0.0, "avg_r": 0.0,
                "consecutive_wins": 0, "consecutive_losses": 0, "expected_value": 0.0}
    nets = [float(d.get("profit", 0.0)) + float(d.get("commission", 0.0)) + float(d.get("swap", 0.0)) for d in deals]
    wins = [n for n in nets if n > 0]; losses = [n for n in nets if n < 0]
    gross_win = sum(wins); gross_loss = abs(sum(losses))
    # Equity curve + max drawdown
    equity = 0.0; peak = 0.0; max_dd = 0.0; curve = []
    for n in nets:
        equity += n; peak = max(peak, equity); max_dd = max(max_dd, peak - equity); curve.append(equity)
    # Sharpe / Sortino on per-trade returns (unit-less; labeled as per-trade)
    mean = sum(nets) / len(nets)
    var = sum((n - mean) ** 2 for n in nets) / len(nets)
    sd = math.sqrt(var) if var > 0 else 0.0
    downside = [min(n, 0.0) for n in nets]
    dd_var = sum(d * d for d in downside) / len(nets)
    sharpe = mean / sd if sd > 0 else 0.0
    sortino = mean / math.sqrt(dd_var) if dd_var > 0 else 0.0
    # Consecutive wins/losses (trailing)
    cw = cl = 0
    for n in reversed(nets):
        if n > 0 and cl == 0: cw += 1
        elif n < 0 and cw == 0: cl += 1
        else: break
    return {
        "total_trades": len(nets), "winning_trades": len(wins), "losing_trades": len(losses),
        "win_rate": len(wins) / len(nets), "net_profit": sum(nets),
        "gross_profit": gross_win, "gross_loss": gross_loss,
        "profit_factor": gross_win / gross_loss if gross_loss > 0 else (float("inf") if gross_win > 0 else 0.0),
        "average_win": gross_win / len(wins) if wins else 0.0,
        "average_loss": sum(losses) / len(losses) if losses else 0.0,
        "expected_value": mean, "max_drawdown": max_dd,
        "recovery_factor": sum(nets) / max_dd if max_dd > 0 else 0.0,
        "sharpe": sharpe, "sortino": sortino,
        "consecutive_wins": cw, "consecutive_losses": cl,
        "equity_curve": curve,
    }

def equity_curve_from_snapshots(snapshots: list[dict[str, Any]]) -> dict[str, list[float]]:
    return {"equity": [float(s.get("equity", 0.0)) for s in snapshots],
            "balance": [float(s.get("balance", 0.0)) for s in snapshots],
            "floating_pnl": [float(s.get("floating_pnl", 0.0)) for s in snapshots]}
