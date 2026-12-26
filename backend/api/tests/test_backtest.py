import random
import pytest
from app.services.backtest import run_backtest

def make_candles(n=400):
    random.seed(7)
    price = 1.1000
    out = []
    for i in range(n):
        o = price
        price += 0.0004 + random.uniform(-0.0008, 0.0008)
        h = max(o, price) + 0.0004; l = min(o, price) - 0.0004
        out.append({"open": o, "high": h, "low": l, "close": price, "volume": 100.0})
    return out

def test_backtest_runs_and_models_costs():
    res = run_backtest(make_candles(), spread_points=15, commission_per_lot=7.0, slippage_points=2)
    m = res["metrics"]
    assert "disclaimer" in m
    for t in res["trades"]:
        assert t["exit_idx"] > t["entry_idx"]  # fills after signal candle (no look-ahead)
