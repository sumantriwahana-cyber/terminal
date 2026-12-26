from __future__ import annotations
from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy.orm import Session

from .. import models, schemas
from ..database import SessionLocal, get_db
from ..security import audit, get_current_user
from ..services import automation as auto_svc
from .accounts import _adapter_for, _get_account

router = APIRouter(prefix="/automation", tags=["automation"])

def _ensure_settings(db: Session, account: models.BrokerAccount) -> models.BrokerAccountSettings:
    if account.settings is None:
        account.settings = models.BrokerAccountSettings(account_id=account.id)
        db.commit(); db.refresh(account.settings)
    return account.settings

@router.post("/start")
def start(body: schemas.AutomationIn, request: Request, db: Session = Depends(get_db),
          user: models.User = Depends(get_current_user)):
    account = _get_account(db, user, body.account_id)
    st = _ensure_settings(db, account)
    if account.trading_mode not in ("FULL_AUTO", "SEMI_AUTO"):
        raise HTTPException(422, "Set account trading_mode to FULL_AUTO (explicit activation required) before starting automation.")
    st.automation_enabled = True; st.automation_paused = False; st.emergency_stop = False
    db.commit()
    symbols = body.__dict__.get("symbols") or ["EURUSD", "XAUUSD"]
    started = auto_svc.start_loop(lambda: SessionLocal(), account.id, symbols)
    audit(db, user.id, "AUTOMATION_START", account.alias, {"symbols": symbols})
    return {"status": "STARTED", "loop_started": started, "account_id": account.id}

@router.post("/stop")
def stop(body: schemas.AutomationIn, db: Session = Depends(get_db), user: models.User = Depends(get_current_user)):
    account = _get_account(db, user, body.account_id)
    st = _ensure_settings(db, account)
    st.automation_enabled = False
    db.commit()
    auto_svc.stop_loop(account.id)
    audit(db, user.id, "AUTOMATION_STOP", account.alias)
    return {"status": "STOPPED", "note": "Open positions are NOT auto-closed by stop; manage them via Positions panel."}

@router.post("/pause")
def pause(body: schemas.AutomationIn, db: Session = Depends(get_db), user: models.User = Depends(get_current_user)):
    account = _get_account(db, user, body.account_id)
    _ensure_settings(db, account).automation_paused = True
    db.commit()
    audit(db, user.id, "AUTOMATION_PAUSE", account.alias)
    return {"status": "PAUSED"}

@router.post("/resume")
def resume(body: schemas.AutomationIn, db: Session = Depends(get_db), user: models.User = Depends(get_current_user)):
    account = _get_account(db, user, body.account_id)
    st = _ensure_settings(db, account)
    st.automation_paused = False
    db.commit()
    audit(db, user.id, "AUTOMATION_RESUME", account.alias)
    return {"status": "RESUMED"}

@router.post("/emergency-stop")
def emergency_stop(body: schemas.AutomationIn, request: Request, db: Session = Depends(get_db),
                   user: models.User = Depends(get_current_user)):
    """STOP REQUESTED -> ENTRY DISABLED. Does NOT claim positions closed if broker unreachable."""
    account = _get_account(db, user, body.account_id)
    st = _ensure_settings(db, account)
    st.emergency_stop = True; st.automation_enabled = False; st.automation_paused = True
    db.commit()
    auto_svc.stop_loop(account.id)
    audit(db, user.id, "EMERGENCY_STOP", account.alias, ip=request.client.host if request.client else "")
    # Best effort: request close-all; report broker truth honestly.
    close_status = "CLOSE_NOT_REQUESTED"
    try:
        adapter = _adapter_for(account)
        results = []
        for p in adapter.get_positions():
            r = adapter.close_position(p.ticket, 1.0)
            results.append({"ticket": p.ticket, "status": r.status})
        close_status = "CLOSE_CONFIRMED" if all(r["status"] == "CONFIRMED" for r in results) else "CLOSE_PARTIAL_OR_FAILED"
    except Exception:
        close_status = "BROKER_UNAVAILABLE"
    return {"status": "ENTRY DISABLED", "close_status": close_status,
            "note": "Emergency stop disables new entries. Position closure is reported only as confirmed by the broker."}

@router.get("/status")
def status(account_id: str, db: Session = Depends(get_db), user: models.User = Depends(get_current_user)):
    account = _get_account(db, user, account_id)
    st = _ensure_settings(db, account)
    return {"account_id": account.id, "trading_mode": account.trading_mode,
            "automation_enabled": st.automation_enabled, "paused": st.automation_paused,
            "emergency_stop": st.emergency_stop, "max_daily_trades": st.max_daily_trades}
