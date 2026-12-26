import math, random
import pytest
from app.services import indicators as ind
from app.services.strategies import CandleData, run_all_engines, ENGINES, aggregate, EngineResult
from app.services.risk_engine import calculate_lot, evaluate_order
from app.services.broker_adapter import SymbolSpec, SimulatedAdapter, Quote
from app.services.analytics import compute_metrics

def trend_candles(n=300, up=True):
    random.seed(42)
    closes, highs, lows = [], [], []
    price = 1.1000
    for i in range(n):
        drift = 0.0006 if up else -0.0006
        price += drift + random.uniform(-0.0004, 0.0004)
        closes.append(price); highs.append(price + 0.0005); lows.append(price - 0.0005)
    return CandleData(closes=closes, highs=highs, lows=lows, volumes=[100.0]*n)

def test_indicator_warmup_is_nan():
    s = ind.ema([1.0]*10, 50)
    assert all(math.isnan(v) for v in s)

def test_rsi_bounds():
    r = ind.rsi([float(i) for i in range(60)], 14)
    assert r[-1] == 100.0  # strictly increasing -> RSI 100

def test_six_engines_uptrend():
    results = [fn(trend_candles(up=True)) for fn in ENGINES.values()]
    assert len(results) == 6
    buy_votes = sum(1 for r in results if r.direction == 1)
    assert buy_votes >= 3, [(r.name, r.direction, r.reason) for r in results]

def test_six_engines_downtrend():
    results = [fn(trend_candles(up=False)) for fn in ENGINES.values()]
    sell_votes = sum(1 for r in results if r.direction == -1)
    assert sell_votes >= 3, [(r.name, r.direction, r.reason) for r in results]

def test_aggregation_neutral_when_mixed():
    rs = [EngineResult("trend_following", 1, 0.9, ""), EngineResult("momentum", -1, 0.9, "")]
    sig = aggregate(rs)
    assert sig.direction == "NEUTRAL"

def test_aggregation_requires_three_engines():
    rs = [EngineResult("trend_following", 1, 1.0, ""), EngineResult("ema_confluence", 1, 1.0, "")]
    sig = aggregate(rs)
    assert sig.direction == "NEUTRAL"  # only 2 agreeing engines

def test_lot_sizing_respects_tick_value_and_step():
    spec = SymbolSpec(symbol="XAUUSD", point=0.01, tick_size=0.01, tick_value=1.0,
                      contract_size=100, volume_min=0.01, volume_max=50, volume_step=0.01)
    vol, risk = calculate_lot(10000, 1.0, 2400.0, 2395.0, spec, 5.0)  # $5 SL, $100 risk
    assert vol == pytest.approx(0.20) and risk == pytest.approx(100.0, abs=1.0)

def test_risk_blocks_emergency_and_disconnect():
    spec = SymbolSpec(symbol="EURUSD")
    base = dict(execution_enabled=True, connected=True, data_status="LIVE", quote_age_sec=1,
                spread_points=10, open_positions_count=0, daily_pnl_pct=0, drawdown_pct=0,
                margin_level=500, consecutive_losses=0, order_state_known=True,
                settings={"max_spread_points": 300, "max_open_positions": 5, "max_daily_loss_pct": 3,
                          "max_drawdown_pct": 15, "min_margin_level_pct": 150,
                          "max_consecutive_losses": 5, "max_lot": 5, "risk_per_trade_pct": 1.0},
                capital_base=10000, entry_price=1.1000, sl_price=1.0950, spec=spec, requested_volume=0.01)
    d = evaluate_order(emergency_stop=True, **base)
    assert not d.approved and d.rule == "EMERGENCY_STOP"
    d2 = evaluate_order(emergency_stop=False, **{**base, "connected": False})
    assert not d2.approved and d2.rule == "BROKER_DISCONNECTED"
    d3 = evaluate_order(emergency_stop=False, **base)
    assert d3.approved and d3.volume > 0

def test_simulated_adapter_labeled_and_no_invented_prices():
    a = SimulatedAdapter()
    with pytest.raises(ConnectionError):
        a.get_market_quote("EURUSD")  # refuses to invent a price
    a.set_quote(Quote(symbol="EURUSD", bid=1.1000, ask=1.1002, spread=0.0002,
                      timestamp_ms=0, provider="TEST", data_status="SIMULATED"))
    r = a.submit_market_order("EURUSD", "BUY", 0.10)
    assert r.status == "CONFIRMED" and r.fill_price == 1.1002 and "SIMULATED" in r.comment

def test_analytics_closed_deals_only():
    deals = [{"profit": 100, "commission": -5, "swap": 0}, {"profit": -50, "commission": -5, "swap": -2}]
    m = compute_metrics(deals)
    assert m["total_trades"] == 2 and m["net_profit"] == pytest.approx(38.0)
    assert m["win_rate"] == pytest.approx(0.5)
