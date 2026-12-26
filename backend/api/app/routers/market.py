from __future__ import annotations
import math
import time
from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from .. import models
from ..database import get_db
from ..security import get_current_user
from ..services import indicators as ind
from .accounts import _adapter_for, _get_account, resolve_symbol

router = APIRouter(prefix="/market", tags=["market"])

VALID_TIMEFRAMES = {"M1","M2","M3","M4","M5","M6","M10","M12","M15","M20","M30",
                    "H1","H2","H3","H4","H6","H8","H12","D1","W1","MN1"}


@router.get("/symbols")
def list_symbols(account_id: str, db: Session = Depends(get_db), user: models.User = Depends(get_current_user)):
    account = _get_account(db, user, account_id)
    try:
        symbols = _adapter_for(account).get_symbols()
    except Exception as exc:
        raise HTTPException(503, f"Broker unavailable: {exc}")
    return {"symbols": symbols, "mappings": {m.canonical: m.broker_symbol for m in account.symbol_mappings}}


@router.get("/quote/{symbol}")
def quote(symbol: str, account_id: str, db: Session = Depends(get_db), user: models.User = Depends(get_current_user)):
    account = _get_account(db, user, account_id)
    broker_symbol = resolve_symbol(db, account, symbol)
    try:
        q = _adapter_for(account).get_market_quote(broker_symbol)
    except Exception as exc:
        raise HTTPException(503, f"No live quote (NOT CONNECTED / UNAVAILABLE): {exc}")
    return {"symbol": symbol.upper(), "broker_symbol": broker_symbol, "bid": q.bid, "ask": q.ask,
            "spread": q.spread, "timestamp_ms": q.timestamp_ms, "provider": q.provider,
            "data_status": q.data_status, "latency_ms": q.latency_ms,
            "age_sec": max(0.0, (time.time() * 1000 - q.timestamp_ms) / 1000)}


@router.get("/candles/{symbol}")
def candles(symbol: str, account_id: str, timeframe: str = "M15", limit: int = Query(300, le=2000),
            db: Session = Depends(get_db), user: models.User = Depends(get_current_user)):
    if timeframe not in VALID_TIMEFRAMES:
        raise HTTPException(422, f"Unsupported timeframe {timeframe}. Supported: {sorted(VALID_TIMEFRAMES)}")
    account = _get_account(db, user, account_id)
    broker_symbol = resolve_symbol(db, account, symbol)
    try:
        raw = _adapter_for(account).get_candles(broker_symbol, timeframe, limit)
    except NotImplementedError as exc:
        raise HTTPException(501, f"NOT IMPLEMENTED/NOT CONNECTED: {exc}")
    except Exception as exc:
        raise HTTPException(503, f"Candles unavailable from broker feed: {exc}")
    out = []
    for c in raw:
        out.append({"time": int(c.get("time", c.get("timestamp_ms", 0))),
                    "open": float(c.get("open", 0)), "high": float(c.get("high", 0)),
                    "low": float(c.get("low", 0)), "close": float(c.get("close", 0)),
                    "volume": float(c.get("volume", c.get("tick_volume", 0)))})
    return {"symbol": symbol.upper(), "broker_symbol": broker_symbol, "timeframe": timeframe,
            "data_status": "LIVE" if out else "UNAVAILABLE", "candles": out}


@router.get("/indicators/{symbol}")
def indicator_series(symbol: str, account_id: str, timeframe: str = "M15", limit: int = Query(300, le=2000),
                     db: Session = Depends(get_db), user: models.User = Depends(get_current_user)):
    """Indicator bundle for chart overlay. Warm-up values are null (never fabricated)."""
    data = candles(symbol, account_id, timeframe, limit, db, user)
    closes = [c["close"] for c in data["candles"]]
    highs = [c["high"] for c in data["candles"]]
    lows = [c["low"] for c in data["candles"]]
    vols = [c["volume"] for c in data["candles"]]
    def clean(series):
        return [v if math.isfinite(v) else None for v in series]
    upper, mid, lower = ind.bollinger(closes, 20, 2.0)
    macd_l, macd_s, macd_h = ind.macd(closes)
    stoch_k, stoch_d = ind.stochastic(highs, lows, closes)
    return {"symbol": symbol.upper(), "timeframe": timeframe,
            "ema9": clean(ind.ema(closes, 9)), "ema21": clean(ind.ema(closes, 21)),
            "ema50": clean(ind.ema(closes, 50)), "ema200": clean(ind.ema(closes, 200)),
            "sma20": clean(ind.sma(closes, 20)), "rsi14": clean(ind.rsi(closes, 14)),
            "atr14": clean(ind.atr(highs, lows, closes, 14)),
            "adx14": clean(ind.adx(highs, lows, closes, 14)),
            "bollinger_upper": clean(upper), "bollinger_mid": clean(mid), "bollinger_lower": clean(lower),
            "macd": clean(macd_l), "macd_signal": clean(macd_s), "macd_hist": clean(macd_h),
            "stoch_k": clean(stoch_k), "stoch_d": clean(stoch_d),
            "note": "Null = warm-up period; indicator not valid yet."}


@router.get("/specification/{symbol}")
def specification(symbol: str, account_id: str, db: Session = Depends(get_db), user: models.User = Depends(get_current_user)):
    account = _get_account(db, user, account_id)
    broker_symbol = resolve_symbol(db, account, symbol)
    try:
        spec = _adapter_for(account).get_symbol_info(broker_symbol)
    except Exception as exc:
        raise HTTPException(503, f"Specification unavailable (NOT CONNECTED): {exc}")
    return {"symbol": symbol.upper(), "broker_symbol": broker_symbol, **vars(spec)}
