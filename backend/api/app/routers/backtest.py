from __future__ import annotations
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from .. import models, schemas
from ..database import get_db
from ..security import get_current_user
from ..services.backtest import run_backtest
from .accounts import _adapter_for, _get_account, resolve_symbol
from .market import candles as fetch_candles

router = APIRouter(prefix="/backtest", tags=["backtesting"])

@router.post("/run")
def run(body: schemas.BacktestIn, db: Session = Depends(get_db), user: models.User = Depends(get_current_user)):
    """Backtest on supplied candles OR broker candles if account_id provided.
    Historical simulation only — labeled as backtest, never as live results."""
    candles = body.candles
    p = body.parameters or {}
    if not candles and p.get("account_id"):
        data = fetch_candles(body.symbol, p["account_id"], body.timeframe, 1000, db, user)
        candles = data["candles"]
    if len(candles) < 60:
        raise HTTPException(422, "Backtest requires at least 60 candles (supply candles or a connected broker account).")
    try:
        result = run_backtest(
            candles, strategy_name=body.strategy_name, initial_balance=body.initial_balance,
            spread_points=body.spread_points, commission_per_lot=body.commission_per_lot,
            slippage_points=body.slippage_points, risk_pct=float(p.get("risk_pct", 1.0)),
            atr_mult=float(p.get("atr_mult", 2.0)))
    except ValueError as exc:
        raise HTTPException(422, str(exc))
    run_row = models.BacktestRun(user_id=user.id, symbol=body.symbol.upper(), timeframe=body.timeframe,
                                 strategy_name=body.strategy_name, parameters=body.parameters,
                                 metrics=result["metrics"], trades=result["trades"])
    db.add(run_row); db.commit()
    return {"run_id": run_row.id, "symbol": body.symbol.upper(), "timeframe": body.timeframe,
            "strategy": body.strategy_name, "metrics": result["metrics"], "trades": result["trades"],
            "disclaimer": "Historical backtest with modeled spread/commission/slippage. Past performance does not guarantee future results."}

@router.get("/runs")
def runs(limit: int = 20, db: Session = Depends(get_db), user: models.User = Depends(get_current_user)):
    rows = db.query(models.BacktestRun).filter(models.BacktestRun.user_id == user.id)\
        .order_by(models.BacktestRun.created_at.desc()).limit(min(limit, 100)).all()
    return [{"id": r.id, "symbol": r.symbol, "timeframe": r.timeframe, "strategy": r.strategy_name,
             "metrics": r.metrics, "created_at": r.created_at.isoformat() if r.created_at else None} for r in rows]
