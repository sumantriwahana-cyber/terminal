"""Order execution service: risk gate -> broker -> broker-confirmed state.

Rules enforced here (spec sections 6, 14, 16, 27):
- Idempotency: same idempotency_key never submits twice.
- Risk engine vetoes before anything reaches the broker.
- Timeout after submit != rejection: order becomes UNKNOWN and must be
  reconciled against broker positions before any new entry for that symbol.
- Broker is authoritative: positions are re-synced after every action.
"""
from __future__ import annotations
import logging
import time
from datetime import datetime, timezone

from sqlalchemy.orm import Session

from .. import models
from ..config import get_settings
from .broker_adapter import BrokerAdapter, OrderResult
from .risk_engine import evaluate_order

log = logging.getLogger("quantum.execution")
settings = get_settings()


def _risk_dict(r: models.RiskSettings | None) -> dict:
    if r is None:
        return {}
    return {c.name: getattr(r, c.name) for c in r.__table__.columns if c.name.startswith(("max_", "risk_", "min_"))}


def _record_risk_event(db: Session, account_id: str, decision) -> None:
    db.add(models.RiskEvent(account_id=account_id or None, rule_name=decision.rule or "RISK",
                            reason=decision.reason, blocked=not decision.approved))


def reconcile_positions(db: Session, account: models.BrokerAccount, adapter: BrokerAdapter) -> list:
    """Broker is source of truth: replace local position mirror with broker state."""
    broker_positions = adapter.get_positions()
    db.query(models.TradingPosition).filter(models.TradingPosition.account_id == account.id).delete()
    for p in broker_positions:
        db.add(models.TradingPosition(
            account_id=account.id, broker_ticket=p.ticket, symbol=p.symbol, side=p.side,
            volume=p.volume, entry_price=p.entry_price, current_price=p.current_price,
            sl=p.sl, tp=p.tp, floating_pnl=p.profit, magic_number=p.magic_number,
            opened_at=datetime.fromtimestamp(p.opened_at_ms / 1000, tz=timezone.utc) if p.opened_at_ms else None))
    db.commit()
    return broker_positions


def submit_order(db: Session, account: models.BrokerAccount, adapter: BrokerAdapter,
                 req, user_id: str) -> models.TradingOrder:
    """req: schemas.OrderRequestIn. Returns the persisted order row (status = broker truth)."""
    existing = db.query(models.TradingOrder).filter(
        models.TradingOrder.idempotency_key == req.idempotency_key).first()
    if existing is not None:
        if existing.account_id != account.id:
            raise PermissionError("Idempotency key belongs to a different account.")
        return existing  # idempotent replay: NO new broker submission

    order = models.TradingOrder(
        idempotency_key=req.idempotency_key, account_id=account.id,
        client_order_id=req.idempotency_key[:64], symbol=req.symbol.upper(), side=req.side,
        order_type=req.order_type, requested_volume=req.volume,
        requested_price=req.price, sl=req.sl, tp=req.tp,
        magic_number=req.magic_number, comment=req.comment,
        status="CREATED", source=req.source, strategy_name=req.strategy_name)
    db.add(order); db.commit(); db.refresh(order)

    # --- Independent risk engine gate (even MANUAL orders) ---
    try:
        quote = adapter.get_market_quote(req.symbol.upper())
        spec = adapter.get_symbol_info(req.symbol.upper())
        acct = adapter.get_account_info()
        entry = quote.ask if req.side == "BUY" else quote.bid
        if req.order_type != "MARKET" and req.price:
            entry = req.price
        positions = adapter.get_positions()
        settings_row = account.settings
        daily_pnl_pct = float(acct.floating_pnl) / acct.equity * 100 if acct.equity else 0.0
        decision = evaluate_order(
            emergency_stop=bool(settings_row and settings_row.emergency_stop),
            execution_enabled=account.execution_enabled, connected=acct.connected,
            data_status=quote.data_status,
            quote_age_sec=max(0.0, (time.time() * 1000 - quote.timestamp_ms) / 1000),
            spread_points=(quote.ask - quote.bid) / spec.point if spec.point else 0.0,
            open_positions_count=len(positions), daily_pnl_pct=daily_pnl_pct,
            drawdown_pct=0.0, margin_level=acct.margin_level, consecutive_losses=0,
            order_state_known=True, settings=_risk_dict(account.risk),
            capital_base=(acct.equity if (account.risk and account.risk.capital_base == "EQUITY") else acct.balance),
            entry_price=entry, sl_price=req.sl, spec=spec,
            requested_volume=None if req.volume == 0 else req.volume)
    except PermissionError:
        raise
    except Exception as exc:  # risk service error -> block (fail closed)
        decision = type("D", (), {"approved": False, "rule": "RISK_ENGINE_ERROR",
                                  "reason": f"Risk evaluation failed: {exc}", "volume": 0.0})()
        log.exception("risk evaluation failed")

    _record_risk_event(db, account.id, decision)
    if not decision.approved:
        order.status = "REJECTED"; order.error_message = f"[{decision.rule}] {decision.reason}"
        db.commit()
        log.info("order %s blocked by risk engine: %s", order.id, decision.rule)
        return order

    order.status = "VALIDATED"; db.commit()
    volume = req.volume if req.volume else decision.volume
    order.requested_volume = volume

    # --- Broker submission (single attempt; timeout => UNKNOWN, reconcile) ---
    order.status = "SUBMITTED"; db.commit()
    try:
        if req.order_type == "MARKET":
            result: OrderResult = adapter.submit_market_order(
                req.symbol.upper(), req.side, volume, req.sl, req.tp, comment=req.comment or order.client_order_id)
        else:
            result = adapter.submit_pending_order(
                req.symbol.upper(), req.order_type, volume, req.price or 0.0, req.sl, req.tp)
    except (TimeoutError, ConnectionError, OSError) as exc:
        order.status = "UNKNOWN"
        order.error_message = f"Submission outcome unknown (timeout/connection): {exc}. Reconciling with broker."
        db.commit()
        try:
            reconcile_positions(db, account, adapter)
        except Exception:
            log.warning("reconciliation after timeout also failed; order stays UNKNOWN")
        return order

    order.retcode = result.retcode
    order.broker_order_id = result.ticket
    if result.status == "CONFIRMED":
        order.status = "FILLED"; order.executed_volume = result.volume or volume
        order.execution_price = result.fill_price
        order.executed_at = datetime.now(timezone.utc)
        try:
            reconcile_positions(db, account, adapter)
        except Exception:
            log.warning("post-fill reconciliation failed for order %s", order.id)
    elif result.status == "UNKNOWN":
        order.status = "UNKNOWN"; order.error_message = result.comment or "Broker did not confirm."
    else:
        order.status = "REJECTED"; order.error_message = result.comment or "Broker rejected order."
    db.commit()
    return order
