from __future__ import annotations
from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy.orm import Session

from .. import models, schemas
from ..database import get_db
from ..security import audit, decrypt_secret, encrypt_secret, get_current_user
from ..services.broker_adapter import Mt5GatewayAdapter
from ..config import get_settings

router = APIRouter(prefix="/accounts", tags=["accounts"])
settings = get_settings()

def _to_out(a: models.BrokerAccount) -> schemas.AccountOut:
    return schemas.AccountOut(id=a.id, alias=a.alias, broker_name=a.broker_name, broker_server=a.broker_server,
                              gateway_url=a.gateway_url, account_login_masked=a.account_login_masked,
                              account_type=a.account_type, margin_mode=a.margin_mode, currency=a.currency,
                              leverage=a.leverage, group_name=a.group_name, trading_mode=a.trading_mode,
                              execution_enabled=a.execution_enabled, status=a.status,
                              last_error=a.last_error, last_sync_at=a.last_sync_at)

def _get_account(db: Session, user: models.User, account_id: str) -> models.BrokerAccount:
    a = db.query(models.BrokerAccount).filter(models.BrokerAccount.id == account_id, models.BrokerAccount.user_id == user.id).first()
    if a is None:
        raise HTTPException(404, "Account not found")
    return a

def _adapter_for(a: models.BrokerAccount) -> Mt5GatewayAdapter:
    token = decrypt_secret(a.gateway_token_enc) if a.gateway_token_enc else settings.mt5_gateway_token
    return Mt5GatewayAdapter(gateway_url=a.gateway_url or settings.mt5_gateway_url, gateway_token=token)

@router.get("", response_model=list[schemas.AccountOut])
def list_accounts(db: Session = Depends(get_db), user: models.User = Depends(get_current_user)):
    return [_to_out(a) for a in db.query(models.BrokerAccount).filter(models.BrokerAccount.user_id == user.id).all()]

@router.post("", response_model=schemas.AccountOut, status_code=201)
def create_account(body: schemas.AccountCreate, request: Request, db: Session = Depends(get_db), user: models.User = Depends(get_current_user)):
    if db.query(models.BrokerAccount).filter(models.BrokerAccount.user_id == user.id, models.BrokerAccount.alias == body.alias).first():
        raise HTTPException(409, "Alias already exists for this user")
    a = models.BrokerAccount(user_id=user.id, alias=body.alias, broker_name=body.broker_name, broker_server=body.broker_server,
                             gateway_url=body.gateway_url, gateway_token_enc=encrypt_secret(body.gateway_token) if body.gateway_token else None,
                             account_login_masked=body.account_login_masked, account_type=body.account_type,
                             margin_mode=body.margin_mode, currency=body.currency, leverage=body.leverage,
                             group_name=body.group_name, trading_mode=body.trading_mode)
    db.add(a); db.flush()
    a.settings = models.BrokerAccountSettings(account_id=a.id)
    a.risk = models.RiskSettings(account_id=a.id)
    db.commit(); db.refresh(a)
    audit(db, user.id, "ACCOUNT_CREATE", a.alias, ip=request.client.host if request.client else "")
    return _to_out(a)

@router.get("/{account_id}", response_model=schemas.AccountOut)
def get_account(account_id: str, db: Session = Depends(get_db), user: models.User = Depends(get_current_user)):
    return _to_out(_get_account(db, user, account_id))

@router.patch("/{account_id}", response_model=schemas.AccountOut)
def update_account(account_id: str, body: schemas.AccountUpdate, db: Session = Depends(get_db), user: models.User = Depends(get_current_user)):
    a = _get_account(db, user, account_id)
    for k, v in body.model_dump(exclude_unset=True).items():
        setattr(a, k, v)
    db.commit(); db.refresh(a)
    return _to_out(a)

@router.post("/{account_id}/connect")
def connect_account(account_id: str, request: Request, db: Session = Depends(get_db), user: models.User = Depends(get_current_user)):
    a = _get_account(db, user, account_id)
    adapter = _adapter_for(a)
    try:
        info = adapter.connect()
    except ConnectionError as exc:
        a.status = "BROKER_UNAVAILABLE"; a.last_error = str(exc); db.commit()
        raise HTTPException(503, str(exc))
    a.status = info.status; a.last_error = None
    from datetime import datetime, timezone
    a.last_sync_at = datetime.now(timezone.utc)
    db.add(models.EquitySnapshot(account_id=a.id, balance=info.balance, equity=info.equity,
                                 floating_pnl=info.floating_pnl, margin=info.margin,
                                 margin_free=info.margin_free, margin_level=info.margin_level))
    db.commit()
    audit(db, user.id, "ACCOUNT_CONNECT", a.alias, ip=request.client.host if request.client else "")
    return {"status": info.status, "account": info.__dict__}

@router.post("/{account_id}/disconnect")
def disconnect_account(account_id: str, db: Session = Depends(get_db), user: models.User = Depends(get_current_user)):
    a = _get_account(db, user, account_id)
    _adapter_for(a).disconnect()
    a.status = "DISCONNECTED"; db.commit()
    audit(db, user.id, "ACCOUNT_DISCONNECT", a.alias)
    return {"status": "DISCONNECTED"}

@router.get("/{account_id}/status")
def account_status(account_id: str, db: Session = Depends(get_db), user: models.User = Depends(get_current_user)):
    a = _get_account(db, user, account_id)
    adapter = _adapter_for(a)
    try:
        info = adapter.get_account_info()
        return {"connection_status": adapter.get_connection_status(), "account": info.__dict__}
    except Exception as exc:
        return {"connection_status": "BROKER_UNAVAILABLE", "error": str(exc)}

@router.post("/{account_id}/symbol-mappings", status_code=201)
def add_symbol_mapping(account_id: str, body: schemas.SymbolMappingIn, db: Session = Depends(get_db), user: models.User = Depends(get_current_user)):
    a = _get_account(db, user, account_id)
    m = models.SymbolMapping(account_id=a.id, canonical=body.canonical.upper(), broker_symbol=body.broker_symbol.upper())
    db.add(m); db.commit()
    return {"canonical": m.canonical, "broker_symbol": m.broker_symbol}

@router.get("/{account_id}/symbol-mappings")
def list_symbol_mappings(account_id: str, db: Session = Depends(get_db), user: models.User = Depends(get_current_user)):
    a = _get_account(db, user, account_id)
    return [{"canonical": m.canonical, "broker_symbol": m.broker_symbol} for m in a.symbol_mappings]

def resolve_symbol(db: Session, account: models.BrokerAccount, canonical: str) -> str:
    m = db.query(models.SymbolMapping).filter(models.SymbolMapping.account_id == account.id, models.SymbolMapping.canonical == canonical.upper()).first()
    return m.broker_symbol if m else canonical.upper()
