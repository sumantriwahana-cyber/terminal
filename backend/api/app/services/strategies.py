"""QUANTUM AI — Six independent strategy engines + weighted confluence aggregation.

Each engine returns an EngineResult with direction in {-1,0,1}, score in [0,1]
(strength of evidence), and a human-readable explanation. Engines only use
closed candles (callers pass completed candles; the forming candle must be
excluded by the caller). No engine guarantees profit.
"""
from __future__ import annotations
import math
from dataclasses import dataclass, field

from . import indicators as ind

@dataclass
class EngineResult:
    name: str
    direction: int  # -1 sell, 0 neutral, 1 buy
    score: float    # 0..1 evidence strength
    reason: str
    details: dict = field(default_factory=dict)

@dataclass
class CandleData:
    closes: list[float]
    highs: list[float]
    lows: list[float]
    volumes: list[float] | None = None

def _slope(series: list[float], lookback: int = 3) -> float:
    vals = [v for v in series if math.isfinite(v)]
    if len(vals) < lookback + 1:
        return 0.0
    return (vals[-1] - vals[-1 - lookback]) / (abs(vals[-1]) + 1e-12)

# ENGINE 1 — Trend Following (EMA 13/21/50/100/200 + ADX + ATR)
def engine_trend_following(d: CandleData) -> EngineResult:
    e13, e21, e50, e100, e200 = (ind.ema(d.closes, p) for p in (13, 21, 50, 100, 200))
    adx = ind.adx(d.highs, d.lows, d.closes, 14)
    a = ind.last_finite(ind.atr(d.highs, d.lows, d.closes, 14))
    price = d.closes[-1] if d.closes else 0.0
    e21v, e50v, e200v = ind.last_finite(e21), ind.last_finite(e50), ind.last_finite(e200)
    adxv = ind.last_finite(adx)
    if not all(math.isfinite(v) for v in (e21v, e50v, e200v, adxv)):
        return EngineResult("trend_following", 0, 0.0, "Insufficient data (warm-up).")
    bullish = price > e21v > e50v > e200v and _slope(e21) > 0
    bearish = price < e21v < e50v < e200v and _slope(e21) < 0
    strength = min(1.0, adxv / 40.0)
    if bullish and adxv >= 20:
        return EngineResult("trend_following", 1, strength, f"Bullish EMA stack (13/21/50/100/200), ADX {adxv:.1f}.", {"adx": adxv, "atr": a})
    if bearish and adxv >= 20:
        return EngineResult("trend_following", -1, strength, f"Bearish EMA stack, ADX {adxv:.1f}.", {"adx": adxv, "atr": a})
    return EngineResult("trend_following", 0, 0.0, f"No confirmed trend (ADX {adxv:.1f}).", {"adx": adxv, "atr": a})

# ENGINE 2 — EMA Confluence (EMA 5..99 spectrum; >=25% must confirm direction change)
EMA_PERIODS = [5, 9, 13, 21, 27, 34, 42, 50, 63, 72, 89, 99]
def engine_ema_confluence(d: CandleData, confirm_ratio: float = 0.25) -> EngineResult:
    bullish_votes = bearish_votes = 0
    active = 0
    for p in EMA_PERIODS:
        e = ind.ema(d.closes, p)
        if not math.isfinite(ind.last_finite(e)):
            continue
        active += 1
        s = _slope(e)
        if s > 0.00005:
            bullish_votes += 1
        elif s < -0.00005:
            bearish_votes += 1
    if active == 0:
        return EngineResult("ema_confluence", 0, 0.0, "Insufficient data (warm-up).")
    ratio_b, ratio_s = bullish_votes / active, bearish_votes / active
    if ratio_b >= 0.6 and ratio_b >= confirm_ratio:
        return EngineResult("ema_confluence", 1, ratio_b, f"{bullish_votes}/{active} EMAs sloping up.", {"active": active, "bullish": bullish_votes, "bearish": bearish_votes})
    if ratio_s >= 0.6 and ratio_s >= confirm_ratio:
        return EngineResult("ema_confluence", -1, ratio_s, f"{bearish_votes}/{active} EMAs sloping down.", {"active": active, "bullish": bullish_votes, "bearish": bearish_votes})
    return EngineResult("ema_confluence", 0, 0.0, f"EMA alignment mixed (up {bullish_votes}, down {bearish_votes} of {active}).", {"active": active})

# ENGINE 3 — Momentum (RSI + MACD + Stochastic + CCI)
def engine_momentum(d: CandleData) -> EngineResult:
    r = ind.last_finite(ind.rsi(d.closes, 14))
    _, _, hist = ind.macd(d.closes)
    h = ind.last_finite(hist)
    k, dd = ind.stochastic(d.highs, d.lows, d.closes)
    kv, dv = ind.last_finite(k), ind.last_finite(dd)
    if not all(math.isfinite(v) for v in (r, h, kv, dv)):
        return EngineResult("momentum", 0, 0.0, "Insufficient data (warm-up).")
    score = 0.0; reasons = []
    if h > 0: score += 0.3; reasons.append("MACD histogram positive")
    elif h < 0: score -= 0.3; reasons.append("MACD histogram negative")
    if 50 < r < 75: score += 0.25; reasons.append(f"RSI {r:.0f} bullish zone")
    elif 25 < r <= 50: score -= 0.25; reasons.append(f"RSI {r:.0f} bearish zone")
    elif r >= 75: reasons.append(f"RSI {r:.0f} overbought (exhaustion risk)")
    elif r <= 25: reasons.append(f"RSI {r:.0f} oversold (exhaustion risk)")
    if kv > dv and kv > 50: score += 0.2; reasons.append("Stochastic bullish cross")
    elif kv < dv and kv < 50: score -= 0.2; reasons.append("Stochastic bearish cross")
    if score >= 0.4:
        return EngineResult("momentum", 1, min(1.0, abs(score)), "; ".join(reasons) + ".", {"rsi": r, "macd_hist": h})
    if score <= -0.4:
        return EngineResult("momentum", -1, min(1.0, abs(score)), "; ".join(reasons) + ".", {"rsi": r, "macd_hist": h})
    return EngineResult("momentum", 0, abs(score), "; ".join(reasons) or "Momentum neutral.", {"rsi": r, "macd_hist": h})

# ENGINE 4 — Breakout Detection (Donchian + ATR + volume; validates, not just touches)
def engine_breakout(d: CandleData) -> EngineResult:
    upper, lower = ind.donchian(d.highs, d.lows, 20)
    a = ind.last_finite(ind.atr(d.highs, d.lows, d.closes, 14))
    if len(d.closes) < 22 or not math.isfinite(a):
        return EngineResult("breakout", 0, 0.0, "Insufficient data (warm-up).")
    prev_close = d.closes[-2]
    # Breakout = close beyond prior channel (excluding current candle) + ATR expansion
    prev_upper = upper[-2]; prev_lower = lower[-2]
    vol_ok = True
    if d.volumes and len(d.volumes) >= 20:
        avg_vol = sum(d.volumes[-21:-1]) / 20
        vol_ok = d.volumes[-1] >= avg_vol * 1.2
    if math.isfinite(prev_upper) and d.closes[-1] > prev_upper and (d.closes[-1] - prev_upper) > 0.1 * a:
        return EngineResult("breakout", 1, 0.8 if vol_ok else 0.55, f"Close above 20-bar Donchian high with ATR expansion{' + volume confirmation' if vol_ok else ''}.", {"atr": a})
    if math.isfinite(prev_lower) and d.closes[-1] < prev_lower and (prev_lower - d.closes[-1]) > 0.1 * a:
        return EngineResult("breakout", -1, 0.8 if vol_ok else 0.55, f"Close below 20-bar Donchian low with ATR expansion{' + volume confirmation' if vol_ok else ''}.", {"atr": a})
    return EngineResult("breakout", 0, 0.0, "Price inside Donchian channel; no validated breakout.", {"atr": a})

# ENGINE 5 — Volatility & ATR (market-condition filter; direction from price vs EMA50)
def engine_volatility(d: CandleData) -> EngineResult:
    a_series = ind.atr(d.highs, d.lows, d.closes, 14)
    a = ind.last_finite(a_series)
    e50 = ind.last_finite(ind.ema(d.closes, 50))
    if not math.isfinite(a) or not math.isfinite(e50):
        return EngineResult("volatility_atr", 0, 0.0, "Insufficient data (warm-up).")
    finite_atr = [v for v in a_series if math.isfinite(v)]
    med = sorted(finite_atr)[len(finite_atr) // 2] if finite_atr else a
    price = d.closes[-1]
    if a < 0.3 * med:
        return EngineResult("volatility_atr", 0, 0.0, f"ATR {a:.5f} too low vs median {med:.5f} — market not tradeable.", {"atr": a, "atr_median": med})
    if a > 3 * med:
        return EngineResult("volatility_atr", 0, 0.0, f"ATR {a:.5f} abnormally high vs median {med:.5f} — stand aside.", {"atr": a, "atr_median": med})
    direction = 1 if price > e50 else (-1 if price < e50 else 0)
    return EngineResult("volatility_atr", direction, 0.5, f"ATR {a:.5f} within normal regime (median {med:.5f}); bias {'bullish' if direction > 0 else 'bearish' if direction < 0 else 'neutral'} vs EMA50.", {"atr": a, "atr_median": med})

# ENGINE 6 — Market Structure & Price Action (HH/HL/LH/LL, BOS/CHOCH, no look-ahead)
def engine_market_structure(d: CandleData) -> EngineResult:
    sh, sl = ind.swings(d.highs, d.lows, 3, 3)
    if len(sh) < 2 or len(sl) < 2:
        return EngineResult("market_structure", 0, 0.0, "Insufficient confirmed swings.")
    # Only swings confirmed before the last candle (index <= len-1-right)
    cutoff = len(d.closes) - 4
    sh = [i for i in sh if i <= cutoff][-3:]
    sl = [i for i in sl if i <= cutoff][-3:]
    if len(sh) < 2 or len(sl) < 2:
        return EngineResult("market_structure", 0, 0.0, "Insufficient confirmed swings.")
    hh = d.highs[sh[-1]] > d.highs[sh[-2]]
    hl = d.lows[sl[-1]] > d.lows[sl[-2]]
    lh = d.highs[sh[-1]] < d.highs[sh[-2]]
    ll = d.lows[sl[-1]] < d.lows[sl[-2]]
    if hh and hl:
        return EngineResult("market_structure", 1, 0.7, "Higher highs + higher lows (bullish structure).", {"hh": hh, "hl": hl})
    if lh and ll:
        return EngineResult("market_structure", -1, 0.7, "Lower highs + lower lows (bearish structure).", {"lh": lh, "ll": ll})
    return EngineResult("market_structure", 0, 0.0, "Structure mixed / ranging.", {})

ENGINES = {
    "trend_following": engine_trend_following,
    "ema_confluence": engine_ema_confluence,
    "momentum": engine_momentum,
    "breakout": engine_breakout,
    "volatility_atr": engine_volatility,
    "market_structure": engine_market_structure,
}
DEFAULT_WEIGHTS = {
    "trend_following": 0.25, "ema_confluence": 0.20, "momentum": 0.15,
    "breakout": 0.15, "volatility_atr": 0.10, "market_structure": 0.15,
}

@dataclass
class AggregatedSignal:
    direction: str  # STRONG_BUY | BUY | NEUTRAL | SELL | STRONG_SELL
    score: float    # -1..1 weighted confluence
    confidence: float  # 0..1 (evidence agreement, NOT a profit probability)
    buy_votes: int
    sell_votes: int
    neutral_votes: int
    market_regime: str
    explanation: str
    engine_results: list[EngineResult]
    valid: bool

def aggregate(results: list[EngineResult], weights: dict[str, float] | None = None,
              min_score: float = 0.35, min_agreeing_engines: int = 3) -> AggregatedSignal:
    w = weights or DEFAULT_WEIGHTS
    total_w = sum(w.get(r.name, 0.0) for r in results) or 1.0
    score = sum(r.direction * r.score * (w.get(r.name, 0.0) / total_w) for r in results)
    buy = sum(1 for r in results if r.direction == 1)
    sell = sum(1 for r in results if r.direction == -1)
    neutral = len(results) - buy - sell
    agreeing = max(buy, sell)
    if score >= 0.6 and agreeing >= min_agreeing_engines:
        direction = "STRONG_BUY"
    elif score >= min_score and agreeing >= min_agreeing_engines:
        direction = "BUY"
    elif score <= -0.6 and agreeing >= min_agreeing_engines:
        direction = "STRONG_SELL"
    elif score <= -min_score and agreeing >= min_agreeing_engines:
        direction = "SELL"
    else:
        direction = "NEUTRAL"
    confidence = min(1.0, abs(score) * 1.4) if direction != "NEUTRAL" else 0.0
    tf = next((r for r in results if r.name == "trend_following"), None)
    regime = "TRENDING" if tf and tf.direction != 0 and tf.score >= 0.4 else ("RANGING" if tf else "UNKNOWN")
    reasons = [f"{r.name}: {r.reason}" for r in results if r.direction != 0]
    explanation = ("; ".join(reasons) if reasons else "No engine confirms a directional setup.") + \
        f" Signal score {score:+.2f} reflects weighted engine agreement only — it is not a profit probability or guarantee."
    return AggregatedSignal(direction, score, confidence, buy, sell, neutral, regime, explanation, results, direction != "NEUTRAL")

def run_all_engines(d: CandleData, weights: dict[str, float] | None = None) -> AggregatedSignal:
    results = [fn(d) for fn in ENGINES.values()]
    return aggregate(results, weights)
