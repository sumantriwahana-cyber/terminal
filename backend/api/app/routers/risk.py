from __future__ import annotations
from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy.orm import Session

from .. import models, schemas
from ..database import get_db
from ..security import audit, get_current_user
from ..services.risk_engine import calculate_lot
from .accounts import _adapter_for, _get_account, resolve_symbol

router = APIRouter(prefix="/risk", tags=["risk"])

def _out(r: models.RiskSettings) -> dict:
    return {"account_id": r.account_id, "risk_per_trade_pct": r.risk_per_trade_pct,
            "capital_base": r.capital_base, "max_daily_loss_pct": r.max_daily_loss_pct,
            "max_weekly_loss_pct": r.max_weekly_loss_pct, "max_monthly_loss_pct": r.max_monthly_loss_pct,
            "max_drawdown_pct": r.max_drawdown_pct, "max_open_positions": r.max_open_positions,
            "max_exposure_pct": r.max_exposure_pct, "max_lot": r.max_lot,
            "max_spread_points": r.max_spread_points, "max_slippage_points": r.max_slippage_points,
            "max_consecutive_losses": r.max_consecutive_losses,
            "max_risk_per_symbol_pct": r.max_risk_per_symbol_pct,
            "min_margin_level_pct": r.min_margin_level_pct}

@router.get("/settings")
def get_risk_settings(account_id: str, db: Session = Depends(get_db), user: models.User = Depends(get_current_user)):
    a = _get_account(db, user, account_id)
    if a.risk is None:
        a.risk = models.RiskSettings(account_id=a.id); db.commit(); db.refresh(a.risk)
    return _out(a.risk)

@router.put("/settings")
def update_risk_settings(account_id: str, body: schemas.RiskSettingsIn, request: Request,
                         db: Session = Depends(get_db), user: models.User = Depends(get_current_user)):
    a = _get_account(db, user, account_id)
    if a.risk is None:
        a.risk = models.RiskSettings(account_id=a.id)
    for k, v in body.model_dump().items():
        setattr(a.risk, k, v)
    db.commit(); db.refresh(a.risk)
    audit(db, user.id, "RISK_SETTINGS_UPDATE", a.alias, body.model_dump(),
          ip=request.client.host if request.client else "")
    return _out(a.risk)

@router.get("/status")
def risk_status(account_id: str, db: Session = Depends(get_db), user: models.User = Depends(get_current_user)):
    a = _get_account(db, user, account_id)
    adapter = _adapter_for(a)
    try:
        info = adapter.get_account_info()
        positions = adapter.get_positions()
        connected = info.connected
    except Exception as exc:
        return {"account_id": a.id, "connection_status": "BROKER_UNAVAILABLE", "error": str(exc),
                "entries_allowed": False, "blocked_reason": "Broker disconnected"}
    s = a.settings
    blocked = []
    if s and s.emergency_stop: blocked.append("EMERGENCY_STOP active")
    if not a.execution_enabled: blocked.append("Execution disabled")
    if not connected: blocked.append("Broker disconnected")
    if info.margin_level and a.risk and info.margin_level < a.risk.min_margin_level_pct:
        blocked.append(f"Margin level {info.margin_level:.0f}% below minimum")
    return {"account_id": a.id, "connection_status": adapter.get_connection_status(),
            "entries_allowed": not blocked, "blocked_reason": "; ".join(blocked) or None,
            "open_positions": len(positions), "balance": info.balance, "equity": info.equity,
            "margin_level": info.margin_level, "floating_pnl": info.floating_pnl,
            "emergency_stop": bool(s and s.emergency_stop)}

@router.get("/events")
def risk_events(account_id: str, limit: int = 100, db: Session = Depends(get_db),
                user: models.User = Depends(get_current_user)):
    _get_account(db, user, account_id)
    rows = db.query(models.RiskEvent).filter(models.RiskEvent.account_id == account_id)\
        .order_by(models.RiskEvent.created_at.desc()).limit(min(limit, 500)).all()
    return [{"id": r.id, "rule": r.rule_name, "reason": r.reason, "blocked": r.blocked,
             "created_at": r.created_at.isoformat() if r.created_at else None} for r in rows]

@router.post("/lot-calculation")
def lot_calculation(body: dict, db: Session = Depends(get_db), user: models.User = Depends(get_current_user)):
    """Preview lot sizing using REAL broker symbol specification."""
    account = _get_account(db, user, body["account_id"])
    broker_symbol = resolve_symbol(db, account, body["symbol"])
    adapter = _adapter_for(account)
    spec = adapter.get_symbol_info(broker_symbol)
    info = adapter.get_account_info()
    capital = info.equity if (account.risk and account.risk.capital_base == "EQUITY") else info.balance
    volume, risk_amount = calculate_lot(capital, account.risk.risk_per_trade_pct if account.risk else 1.0,
                                        float(body["entry_price"]), float(body["sl_price"]), spec,
                                        account.risk.max_lot if account.risk else 5.0)
    return {"symbol": body["symbol"].upper(), "broker_symbol": broker_symbol, "volume": volume,
            "risk_amount": risk_amount, "capital_base": capital,
            "specification": {"tick_size": spec.tick_size, "tick_value": spec.tick_value,
                              "contract_size": spec.contract_size, "volume_step": spec.volume_step,
                              "volume_min": spec.volume_min, "volume_max": spec.volume_max}}
