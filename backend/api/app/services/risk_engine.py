"""Independent Risk Engine — veto power over ALL execution (manual, AI, auto).

Operates independently of AI. If anything here fails, entries are blocked.
Lot sizing uses broker contract specification (tick value/size, contract size,
volume step/min/max) — never a naive price-only formula.
"""
from __future__ import annotations
import math
from dataclasses import dataclass

from .broker_adapter import SymbolSpec

@dataclass
class RiskDecision:
    approved: bool
    volume: float = 0.0
    reason: str = ""
    rule: str = ""
    risk_amount: float = 0.0
    warnings: list[str] | None = None

def calculate_lot(capital_base: float, risk_pct: float, entry_price: float, sl_price: float,
                  spec: SymbolSpec, max_lot: float) -> tuple[float, float]:
    """Returns (volume, risk_amount). Volume normalized to broker step."""
    risk_amount = capital_base * (risk_pct / 100.0)
    sl_distance = abs(entry_price - sl_price)
    if sl_distance <= 0 or spec.tick_value <= 0 or spec.tick_size <= 0:
        return 0.0, risk_amount
    ticks = sl_distance / spec.tick_size
    loss_per_lot = ticks * spec.tick_value
    if loss_per_lot <= 0:
        return 0.0, risk_amount
    raw = risk_amount / loss_per_lot
    # Normalize DOWN to volume step (never round up beyond risk)
    if spec.volume_step > 0:
        raw = math.floor(raw / spec.volume_step) * spec.volume_step
    volume = max(0.0, min(raw, spec.volume_max, max_lot))
    if volume < spec.volume_min:
        return 0.0, risk_amount
    # Recompute actual risk at normalized volume
    actual_risk = volume * loss_per_lot
    return round(volume, 8), actual_risk

def evaluate_order(*, emergency_stop: bool, execution_enabled: bool, connected: bool,
                   data_status: str, quote_age_sec: float, spread_points: float,
                   open_positions_count: int, daily_pnl_pct: float, drawdown_pct: float,
                   margin_level: float, consecutive_losses: int, order_state_known: bool,
                   settings: dict, capital_base: float, entry_price: float, sl_price: float,
                   spec: SymbolSpec, requested_volume: float | None = None) -> RiskDecision:
    """Hard gates first (block), then lot sizing. Returns decision; never raises."""
    def block(rule: str, reason: str) -> RiskDecision:
        return RiskDecision(approved=False, reason=reason, rule=rule)
    if emergency_stop:
        return block("EMERGENCY_STOP", "Emergency stop active. Entries disabled.")
    if not execution_enabled:
        return block("EXECUTION_DISABLED", "Execution disabled for this account.")
    if not connected:
        return block("BROKER_DISCONNECTED", "Broker is not connected.")
    if data_status not in ("LIVE", "SIMULATED"):
        return block("DATA_NOT_LIVE", f"Market data status is {data_status}; entries require LIVE data.")
    if quote_age_sec > 20:
        return block("STALE_DATA", f"Quote is {quote_age_sec:.0f}s old (>20s).")
    if not order_state_known:
        return block("ORDER_STATE_UNKNOWN", "Order state cannot be confirmed; refusing new entries until reconciled.")
    if spread_points > settings.get("max_spread_points", 300.0):
        return block("SPREAD_TOO_HIGH", f"Spread {spread_points:.0f} pts exceeds max {settings['max_spread_points']:.0f} pts.")
    if open_positions_count >= settings.get("max_open_positions", 5):
        return block("MAX_POSITIONS", "Maximum open positions reached.")
    if daily_pnl_pct <= -abs(settings.get("max_daily_loss_pct", 3.0)):
        return block("DAILY_LOSS_LIMIT", f"Daily loss {daily_pnl_pct:.2f}% hit limit.")
    if drawdown_pct >= settings.get("max_drawdown_pct", 15.0):
        return block("MAX_DRAWDOWN", f"Drawdown {drawdown_pct:.2f}% hit limit.")
    if 0 < margin_level < settings.get("min_margin_level_pct", 150.0):
        return block("MARGIN_LEVEL_LOW", f"Margin level {margin_level:.0f}% below minimum.")
    if consecutive_losses >= settings.get("max_consecutive_losses", 5):
        return block("MAX_CONSECUTIVE_LOSSES", "Consecutive loss limit reached.")
    if sl_price <= 0:
        # Manual orders may omit SL only with an explicit volume within max_lot.
        if requested_volume is not None and requested_volume > 0:
            if requested_volume > settings.get("max_lot", 5.0):
                return block("VOLUME_EXCEEDS_MAX_LOT", "Requested volume exceeds max lot.")
            return RiskDecision(approved=True, volume=requested_volume, risk_amount=0.0,
                                reason="Approved without SL (manual explicit volume); no risk sizing applied.",
                                warnings=["No stop loss — risk amount cannot be computed."])
        return block("MISSING_SL", "Stop loss is required for risk-based sizing.")
    # Stop-level / freeze-level validation (points)
    if spec.point > 0:
        min_dist = max(spec.stop_level_points, spec.freeze_level_points) * spec.point
        if abs(entry_price - sl_price) < min_dist:
            return block("SL_TOO_CLOSE", f"SL distance below broker stop/freeze level ({min_dist}).")
    volume, risk_amount = calculate_lot(capital_base, settings.get("risk_per_trade_pct", 1.0),
                                        entry_price, sl_price, spec, settings.get("max_lot", 5.0))
    if volume <= 0:
        return block("LOT_TOO_SMALL", "Calculated lot below broker minimum volume for the given risk/SL.")
    if requested_volume is not None and requested_volume > volume * 1.0001:
        return RiskDecision(approved=False, reason=f"Requested volume {requested_volume} exceeds risk-sized max {volume}.", rule="VOLUME_EXCEEDS_RISK")
    return RiskDecision(approved=True, volume=volume, risk_amount=risk_amount,
                        reason=f"Approved: risk {risk_amount:.2f} at volume {volume}.", warnings=[])
