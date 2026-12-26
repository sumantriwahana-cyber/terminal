from __future__ import annotations
from datetime import datetime, timezone
from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy.orm import Session

from .. import models, schemas
from ..database import get_db
from ..security import audit, get_current_user
from ..services.broker_adapter import SimulatedAdapter
from ..services.execution import reconcile_positions, submit_order
from .accounts import _adapter_for, _get_account, resolve_symbol

router = APIRouter(prefix="/trading", tags=["trading"])


def _order_out(o: models.TradingOrder) -> dict:
    return {"id": o.id, "idempotency_key": o.idempotency_key, "client_order_id": o.client_order_id,
            "broker_order_id": o.broker_order_id, "broker_deal_id": o.broker_deal_id,
            "account_id": o.account_id, "symbol": o.symbol, "side": o.side, "order_type": o.order_type,
            "requested_volume": o.requested_volume, "executed_volume": o.executed_volume,
            "requested_price": o.requested_price, "execution_price": o.execution_price,
            "sl": o.sl, "tp": o.tp, "magic_number": o.magic_number, "status": o.status,
            "retcode": o.retcode, "error_message": o.error_message, "source": o.source,
            "created_at": o.created_at.isoformat() if o.created_at else None,
            "executed_at": o.executed_at.isoformat() if o.executed_at else None}


@router.post("/orders", status_code=201)
def place_order(body: schemas.OrderRequestIn, request: Request,
                db: Session = Depends(get_db), user: models.User = Depends(get_current_user)):
    account = _get_account(db, user, body.account_id)
    # Map canonical -> broker symbol for this account before risk/broker calls.
    body = body.model_copy(update={"symbol": resolve_symbol(db, account, body.symbol)})
    adapter = _adapter_for(account)
    try:
        order = submit_order(db, account, adapter, body, user.id)
    except PermissionError as exc:
        raise HTTPException(403, str(exc))
    audit(db, user.id, "ORDER_SUBMIT", order.id,
          {"symbol": order.symbol, "side": order.side, "status": order.status},
          ip=request.client.host if request.client else "")
    return _order_out(order)


@router.get("/orders")
def list_orders(account_id: str | None = None, status: str | None = None,
                limit: int = 100, db: Session = Depends(get_db),
                user: models.User = Depends(get_current_user)):
    q = db.query(models.TradingOrder).join(models.BrokerAccount).filter(
        models.BrokerAccount.user_id == user.id)
    if account_id:
        q = q.filter(models.TradingOrder.account_id == account_id)
    if status:
        q = q.filter(models.TradingOrder.status == status)
    rows = q.order_by(models.TradingOrder.created_at.desc()).limit(min(limit, 500)).all()
    return [_order_out(o) for o in rows]


@router.post("/orders/pending", status_code=201)
def place_pending(body: schemas.OrderRequestIn, request: Request,
                  db: Session = Depends(get_db), user: models.User = Depends(get_current_user)):
    if body.order_type == "MARKET":
        raise HTTPException(422, "Use POST /trading/orders for market orders.")
    body = body.model_copy(update={"source": body.source or "MANUAL"})
    if body.price is None or body.price <= 0:
        raise HTTPException(422, "Pending orders require a trigger price > 0.")
    return place_order(body, request, db, user)


@router.post("/orders/{order_id}/modify")
def modify_order(order_id: str, body: schemas.ModifyPositionIn,
                 db: Session = Depends(get_db), user: models.User = Depends(get_current_user)):
    order = db.query(models.TradingOrder).filter(models.TradingOrder.id == order_id).first()
    if order is None:
        raise HTTPException(404, "Order not found")
    account = _get_account(db, user, order.account_id)
    adapter = _adapter_for(account)
    result = adapter.modify_position(order.broker_order_id or order.id, body.sl, body.tp)
    if result.status != "CONFIRMED":
        raise HTTPException(502, f"Broker did not confirm modification: {result.comment}")
    order.sl, order.tp = body.sl, body.tp
    db.commit()
    return _order_out(order)


@router.post("/orders/{order_id}/cancel")
def cancel_order(order_id: str, db: Session = Depends(get_db),
                 user: models.User = Depends(get_current_user)):
    order = db.query(models.TradingOrder).filter(models.TradingOrder.id == order_id).first()
    if order is None:
        raise HTTPException(404, "Order not found")
    account = _get_account(db, user, order.account_id)
    adapter = _adapter_for(account)
    try:
        result = adapter.cancel_pending_order(order.broker_order_id or order.id)
    except NotImplementedError as exc:
        raise HTTPException(501, f"NOT IMPLEMENTED on this connector: {exc}")
    if result.status != "CONFIRMED":
        raise HTTPException(502, f"Broker did not confirm cancellation: {result.comment}")
    order.status = "CANCELLED"; db.commit()
    audit(db, user.id, "ORDER_CANCEL", order.id)
    return _order_out(order)


@router.get("/positions")
def list_positions(db: Session = Depends(get_db), user: models.User = Depends(get_current_user),
                   account_id: str | None = None, refresh: bool = True):
    """Broker is authoritative: refresh from broker before returning (when connected)."""
    accounts = db.query(models.BrokerAccount).filter(models.BrokerAccount.user_id == user.id).all()
    if account_id:
        accounts = [a for a in accounts if a.id == account_id]
    out = []
    for a in accounts:
        if refresh:
            try:
                reconcile_positions(db, a, _adapter_for(a))
            except Exception:
                pass  # fall back to last synced mirror; status surfaced via /accounts/{id}/status
        for p in db.query(models.TradingPosition).filter(models.TradingPosition.account_id == a.id).all():
            out.append({"id": p.id, "account_id": p.account_id, "ticket": p.broker_ticket,
                        "symbol": p.symbol, "side": p.side, "volume": p.volume,
                        "entry_price": p.entry_price, "current_price": p.current_price,
                        "sl": p.sl, "tp": p.tp, "floating_pnl": p.floating_pnl,
                        "swap": p.swap, "commission": p.commission,
                        "magic_number": p.magic_number, "strategy_name": p.strategy_name,
                        "risk_amount": p.risk_amount,
                        "opened_at": p.opened_at.isoformat() if p.opened_at else None})
    return out


@router.post("/positions/{position_id}/close")
def close_position(position_id: str, db: Session = Depends(get_db),
                   user: models.User = Depends(get_current_user)):
    pos = db.query(models.TradingPosition).filter(models.TradingPosition.id == position_id).first()
    if pos is None:
        raise HTTPException(404, "Position not found (sync positions first)")
    account = _get_account(db, user, pos.account_id)
    result = _adapter_for(account).close_position(pos.broker_ticket, 1.0)
    if result.status != "CONFIRMED":
        raise HTTPException(502, f"Broker did not confirm close: {result.comment}")
    reconcile_positions(db, account, _adapter_for(account))
    audit(db, user.id, "POSITION_CLOSE", pos.broker_ticket)
    return {"status": "CONFIRMED", "ticket": pos.broker_ticket, "exit_price": result.fill_price, "volume": result.volume}


@router.post("/positions/{position_id}/partial-close")
def partial_close(position_id: str, body: schemas.PartialCloseIn,
                  db: Session = Depends(get_db), user: models.User = Depends(get_current_user)):
    pos = db.query(models.TradingPosition).filter(models.TradingPosition.id == position_id).first()
    if pos is None:
        raise HTTPException(404, "Position not found (sync positions first)")
    account = _get_account(db, user, pos.account_id)
    if account.margin_mode == "NETTING":
        raise HTTPException(422, "Partial close on NETTING accounts reduces the net position; use full close or volume-based close per broker rules.")
    result = _adapter_for(account).close_position(pos.broker_ticket, body.fraction)
    if result.status != "CONFIRMED":
        raise HTTPException(502, f"Broker did not confirm partial close: {result.comment}")
    reconcile_positions(db, account, _adapter_for(account))
    audit(db, user.id, "POSITION_PARTIAL_CLOSE", pos.broker_ticket, {"fraction": body.fraction})
    return {"status": "CONFIRMED", "ticket": pos.broker_ticket, "exit_price": result.fill_price, "volume": result.volume}


@router.post("/positions/{position_id}/modify")
def modify_position(position_id: str, body: schemas.ModifyPositionIn,
                    db: Session = Depends(get_db), user: models.User = Depends(get_current_user)):
    pos = db.query(models.TradingPosition).filter(models.TradingPosition.id == position_id).first()
    if pos is None:
        raise HTTPException(404, "Position not found (sync positions first)")
    account = _get_account(db, user, pos.account_id)
    result = _adapter_for(account).modify_position(pos.broker_ticket, body.sl, body.tp)
    if result.status != "CONFIRMED":
        raise HTTPException(502, f"Broker did not confirm modification: {result.comment}")
    reconcile_positions(db, account, _adapter_for(account))
    audit(db, user.id, "POSITION_MODIFY", pos.broker_ticket, {"sl": body.sl, "tp": body.tp})
    return {"status": "CONFIRMED", "ticket": pos.broker_ticket, "sl": body.sl, "tp": body.tp}


@router.post("/positions/close-all")
def close_all(body: dict, db: Session = Depends(get_db), user: models.User = Depends(get_current_user)):
    """Closes positions ONLY for the explicitly selected account."""
    account_id = body.get("account_id")
    if not account_id:
        raise HTTPException(422, "account_id is required — close-all never spans unselected accounts.")
    if body.get("confirm") is not True:
        raise HTTPException(422, "Confirmation required: send {\"confirm\": true}.")
    account = _get_account(db, user, account_id)
    adapter = _adapter_for(account)
    positions = adapter.get_positions()
    results = []
    for p in positions:
        r = adapter.close_position(p.ticket, 1.0)
        results.append({"ticket": p.ticket, "status": r.status, "comment": r.comment})
    reconcile_positions(db, account, adapter)
    audit(db, user.id, "POSITION_CLOSE_ALL", account.alias, {"count": len(results)})
    return {"account_id": account.id, "results": results}
