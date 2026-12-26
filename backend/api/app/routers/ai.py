from __future__ import annotations
from datetime import datetime, timedelta, timezone
from fastapi import APIRouter, Depends, HTTPException, Query, Request
from sqlalchemy.orm import Session

from .. import models
from ..database import get_db
from ..security import audit, get_current_user
from ..services.strategies import CandleData, run_all_engines, ENGINES
from .accounts import _adapter_for, _get_account, resolve_symbol
from .market import candles as fetch_candles

router = APIRouter(prefix="/ai", tags=["ai"])

def _weights_for(account: models.BrokerAccount) -> dict:
    cfg = (account.settings.strategy_config or {}) if account.settings else {}
    w = cfg.get("engine_weights") if isinstance(cfg, dict) else None
    return w if isinstance(w, dict) and w else None

@router.get("/engines")
def list_engines(user: models.User = Depends(get_current_user)):
    return {"engines": list(ENGINES.keys()),
            "note": "6 independent strategy engines. Scores are evidence agreement, NOT profit probabilities."}

@router.get("/analysis")
def analysis(account_id: str, symbol: str, timeframe: str = "M15", limit: int = Query(300, le=2000),
             db: Session = Depends(get_db), user: models.User = Depends(get_current_user)):
    """AI market analysis on CLOSED candles only (last forming candle excluded)."""
    account = _get_account(db, user, account_id)
    data = fetch_candles(symbol, account_id, timeframe, limit, db, user)
    closed = data["candles"][:-1] if len(data["candles"]) > 1 else data["candles"]
    if len(closed) < 50:
        raise HTTPException(422, f"NOT ENOUGH DATA: need >=50 closed candles, got {len(closed)}.")
    cd = CandleData(closes=[c["close"] for c in closed], highs=[c["high"] for c in closed],
                    lows=[c["low"] for c in closed], volumes=[c["volume"] for c in closed])
    sig = run_all_engines(cd, _weights_for(account))
    # SL/TP suggestions from ATR (closed data)
    from ..services import indicators as ind
    atr = ind.last_finite(ind.atr(cd.highs, cd.lows, cd.closes, 14))
    price = cd.closes[-1]
    sl_sugg = tp_sugg = None
    if sig.direction in ("BUY", "STRONG_BUY") and atr == atr and atr > 0:
        sl_sugg, tp_sugg = price - 2 * atr, price + 3 * atr
    elif sig.direction in ("SELL", "STRONG_SELL") and atr == atr and atr > 0:
        sl_sugg, tp_sugg = price + 2 * atr, price - 3 * atr
    record = models.StrategySignal(account_id=account.id, symbol=symbol.upper(), timeframe=timeframe,
        engine_scores={r.name: {"direction": r.direction, "score": r.score, "reason": r.reason} for r in sig.engine_results},
        direction=sig.direction, score=sig.score, confidence=sig.confidence,
        market_regime=sig.market_regime, explanation=sig.explanation,
        valid_until=datetime.now(timezone.utc) + timedelta(minutes=15))
    db.add(record); db.commit()
    return {"symbol": symbol.upper(), "timeframe": timeframe, "direction": sig.direction,
            "score": sig.score, "confidence": sig.confidence, "market_regime": sig.market_regime,
            "buy_votes": sig.buy_votes, "sell_votes": sig.sell_votes, "neutral_votes": sig.neutral_votes,
            "engines": [{"name": r.name, "direction": r.direction, "score": r.score, "reason": r.reason} for r in sig.engine_results],
            "explanation": sig.explanation, "last_closed_price": price,
            "sl_suggestion": sl_sugg, "tp_suggestion": tp_sugg,
            "invalidation": "Signal invalid if structure reverses or a new closed candle flips engine agreement below threshold.",
            "validity": "Valid until next candle close or 15 minutes, whichever first.",
            "disclaimer": "Signal score is weighted engine agreement only — not a profit probability. No profit is guaranteed."}

@router.get("/signals")
def signals(account_id: str | None = None, symbol: str | None = None, limit: int = 50,
            db: Session = Depends(get_db), user: models.User = Depends(get_current_user)):
    q = db.query(models.StrategySignal).join(models.BrokerAccount).filter(models.BrokerAccount.user_id == user.id)
    if account_id: q = q.filter(models.StrategySignal.account_id == account_id)
    if symbol: q = q.filter(models.StrategySignal.symbol == symbol.upper())
    rows = q.order_by(models.StrategySignal.created_at.desc()).limit(min(limit, 200)).all()
    return [{"id": r.id, "symbol": r.symbol, "timeframe": r.timeframe, "direction": r.direction,
             "score": r.score, "confidence": r.confidence, "market_regime": r.market_regime,
             "explanation": r.explanation, "created_at": r.created_at.isoformat() if r.created_at else None} for r in rows]

@router.post("/strategies/activate")
def activate_strategy(body: dict, request: Request, db: Session = Depends(get_db),
                      user: models.User = Depends(get_current_user)):
    account = _get_account(db, user, body["account_id"])
    if account.settings is None:
        account.settings = models.BrokerAccountSettings(account_id=account.id)
    cfg = dict(account.settings.strategy_config or {})
    cfg["active_strategy"] = body.get("strategy_name", "confluence")
    if "engine_weights" in body:
        w = body["engine_weights"]
        total = sum(float(v) for v in w.values())
        if total <= 0: raise HTTPException(422, "Engine weights must sum > 0")
        cfg["engine_weights"] = {k: float(v) / total for k, v in w.items()}  # normalized
    account.settings.strategy_config = cfg
    db.commit()
    audit(db, user.id, "STRATEGY_ACTIVATE", account.alias, {"strategy": cfg.get("active_strategy")})
    return {"account_id": account.id, "strategy_config": cfg}

@router.post("/strategies/deactivate")
def deactivate_strategy(body: dict, db: Session = Depends(get_db), user: models.User = Depends(get_current_user)):
    account = _get_account(db, user, body["account_id"])
    if account.settings:
        cfg = dict(account.settings.strategy_config or {}); cfg.pop("active_strategy", None)
        account.settings.strategy_config = cfg; db.commit()
    audit(db, user.id, "STRATEGY_DEACTIVATE", account.alias)
    return {"account_id": account.id, "active_strategy": None}
