from __future__ import annotations
from collections import defaultdict
from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from .. import models
from ..database import get_db
from ..security import get_current_user
from ..services.analytics import compute_metrics, equity_curve_from_snapshots
from .accounts import _get_account

router = APIRouter(prefix="/analytics", tags=["analytics"])

def _deals_for(db: Session, user: models.User, account_id: str | None) -> list[dict]:
    q = db.query(models.TradingDeal).join(models.BrokerAccount).filter(models.BrokerAccount.user_id == user.id)
    if account_id:
        q = q.filter(models.TradingDeal.account_id == account_id)
    rows = q.order_by(models.TradingDeal.deal_time.asc()).all()
    return [{"profit": r.profit, "commission": r.commission, "swap": r.swap,
             "symbol": r.symbol, "strategy_name": r.strategy_name,
             "deal_time": r.deal_time} for r in rows]

@router.get("/performance")
def performance(account_id: str | None = None, db: Session = Depends(get_db),
                user: models.User = Depends(get_current_user)):
    deals = _deals_for(db, user, account_id)
    m = compute_metrics(deals)
    m.pop("equity_curve", None)
    by_symbol: dict[str, float] = defaultdict(float)
    by_strategy: dict[str, float] = defaultdict(float)
    for d in deals:
        net = d["profit"] + d["commission"] + d["swap"]
        by_symbol[d["symbol"]] += net
        by_strategy[d.get("strategy_name") or "MANUAL"] += net
    m["by_symbol"] = dict(by_symbol)
    m["by_strategy"] = dict(by_strategy)
    m["note"] = "Computed from closed broker deals only (open positions excluded). Includes commission/swap when available."
    return m

@router.get("/equity")
def equity(account_id: str, db: Session = Depends(get_db), user: models.User = Depends(get_current_user)):
    _get_account(db, user, account_id)
    rows = db.query(models.EquitySnapshot).filter(models.EquitySnapshot.account_id == account_id)\
        .order_by(models.EquitySnapshot.created_at.asc()).limit(5000).all()
    return {"account_id": account_id, **equity_curve_from_snapshots(
        [{"equity": r.equity, "balance": r.balance, "floating_pnl": r.floating_pnl} for r in rows]),
        "points": len(rows)}

@router.get("/drawdown")
def drawdown(account_id: str, db: Session = Depends(get_db), user: models.User = Depends(get_current_user)):
    _get_account(db, user, account_id)
    rows = db.query(models.EquitySnapshot).filter(models.EquitySnapshot.account_id == account_id)\
        .order_by(models.EquitySnapshot.created_at.asc()).limit(5000).all()
    curve, peak, series = 0.0, 0.0, []
    for r in rows:
        curve = r.equity; peak = max(peak, curve)
        series.append(peak - curve)
    deals = _deals_for(db, user, account_id)
    m = compute_metrics(deals)
    return {"account_id": account_id, "drawdown_series": series,
            "max_drawdown_from_deals": m["max_drawdown"], "recovery_factor": m["recovery_factor"]}
