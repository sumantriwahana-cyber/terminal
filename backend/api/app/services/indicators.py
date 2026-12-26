"""Technical indicator engine — pure Python, no look-ahead bias.

Every series function returns a list aligned with input closes (same length).
Values before warm-up are NaN so strategies never emit valid signals early.
"""
from __future__ import annotations
import math

NAN = float("nan")

def _clean(values: list[float]) -> list[float]:
    return [float(v) if v is not None and math.isfinite(float(v)) else NAN for v in values]

def sma(values: list[float], period: int) -> list[float]:
    vals = _clean(values)
    out: list[float] = [NAN] * len(vals)
    if period <= 0 or len(vals) < period:
        return out
    window = 0.0
    for i, v in enumerate(vals):
        if not math.isfinite(v):
            continue
        window += v
        if i >= period:
            window -= vals[i - period]
        if i >= period - 1:
            out[i] = window / period
    return out

def ema(values: list[float], period: int) -> list[float]:
    vals = _clean(values)
    out: list[float] = [NAN] * len(vals)
    if period <= 0 or len(vals) < period:
        return out
    k = 2.0 / (period + 1)
    seed = sum(vals[:period]) / period
    out[period - 1] = seed
    prev = seed
    for i in range(period, len(vals)):
        if not math.isfinite(vals[i]):
            continue
        prev = vals[i] * k + prev * (1 - k)
        out[i] = prev
    return out

def rsi(values: list[float], period: int = 14) -> list[float]:
    vals = _clean(values)
    out: list[float] = [NAN] * len(vals)
    if len(vals) < period + 1:
        return out
    gains, losses = [], []
    for i in range(1, period + 1):
        d = vals[i] - vals[i - 1]
        gains.append(max(d, 0.0)); losses.append(max(-d, 0.0))
    avg_gain = sum(gains) / period
    avg_loss = sum(losses) / period
    out[period] = 100.0 if avg_loss == 0 else 100 - 100 / (1 + avg_gain / avg_loss)
    for i in range(period + 1, len(vals)):
        d = vals[i] - vals[i - 1]
        avg_gain = (avg_gain * (period - 1) + max(d, 0.0)) / period
        avg_loss = (avg_loss * (period - 1) + max(-d, 0.0)) / period
        out[i] = 100.0 if avg_loss == 0 else 100 - 100 / (1 + avg_gain / avg_loss)
    return out

def atr(highs: list[float], lows: list[float], closes: list[float], period: int = 14) -> list[float]:
    n = len(closes)
    out: list[float] = [NAN] * n
    if n < period + 1:
        return out
    trs: list[float] = []
    for i in range(1, n):
        trs.append(max(highs[i] - lows[i], abs(highs[i] - closes[i - 1]), abs(lows[i] - closes[i - 1])))
    val = sum(trs[:period]) / period
    out[period] = val
    for i in range(period + 1, n):
        val = (val * (period - 1) + trs[i - 1]) / period
        out[i] = val
    return out

def macd(values: list[float], fast: int = 12, slow: int = 26, signal: int = 9) -> tuple[list[float], list[float], list[float]]:
    ef, es = ema(values, fast), ema(values, slow)
    line = [f - s if math.isfinite(f) and math.isfinite(s) else NAN for f, s in zip(ef, es)]
    # signal line: EMA over finite prefix of macd line
    finite = [v for v in line if math.isfinite(v)]
    sig_finite = ema(finite, signal) if len(finite) >= signal else [NAN] * len(finite)
    sig: list[float] = [NAN] * len(line)
    idx = 0
    for i, v in enumerate(line):
        if math.isfinite(v):
            sig[i] = sig_finite[idx] if idx < len(sig_finite) else NAN
            idx += 1
    hist = [l - s if math.isfinite(l) and math.isfinite(s) else NAN for l, s in zip(line, sig)]
    return line, sig, hist

def adx(highs: list[float], lows: list[float], closes: list[float], period: int = 14) -> list[float]:
    n = len(closes)
    out: list[float] = [NAN] * n
    if n < 2 * period + 1:
        return out
    plus_dm, minus_dm, tr = [], [], []
    for i in range(1, n):
        up = highs[i] - highs[i - 1]; down = lows[i - 1] - lows[i]
        plus_dm.append(up if up > down and up > 0 else 0.0)
        minus_dm.append(down if down > up and down > 0 else 0.0)
        tr.append(max(highs[i] - lows[i], abs(highs[i] - closes[i - 1]), abs(lows[i] - closes[i - 1])))
    def wilder(vals: list[float]) -> list[float]:
        res: list[float] = [NAN] * len(vals)
        if len(vals) < period:
            return res
        s = sum(vals[:period])
        res[period - 1] = s
        for i in range(period, len(vals)):
            s = s - s / period + vals[i]
            res[i] = s
        return res
    str_ = wilder(tr); sp = wilder(plus_dm); sm = wilder(minus_dm)
    dx: list[float] = [NAN] * n
    for i in range(1, n):
        if math.isfinite(str_[i - 1]) and str_[i - 1] > 0:
            pdi = 100 * sp[i - 1] / str_[i - 1]; mdi = 100 * sm[i - 1] / str_[i - 1]
            dx[i] = 100 * abs(pdi - mdi) / (pdi + mdi) if (pdi + mdi) > 0 else 0.0
    finite_dx = [v for v in dx if math.isfinite(v)]
    if len(finite_dx) >= period:
        adx_finite = ema(finite_dx, period)
        idx = 0
        for i in range(n):
            if math.isfinite(dx[i]):
                out[i] = adx_finite[idx] if idx < len(adx_finite) else NAN
                idx += 1
    return out

def bollinger(values: list[float], period: int = 20, mult: float = 2.0) -> tuple[list[float], list[float], list[float]]:
    mid = sma(values, period)
    upper: list[float] = [NAN] * len(values); lower: list[float] = [NAN] * len(values)
    for i in range(len(values)):
        if math.isfinite(mid[i]):
            window = values[i - period + 1 : i + 1]
            var = sum((v - mid[i]) ** 2 for v in window) / period
            sd = math.sqrt(var)
            upper[i] = mid[i] + mult * sd; lower[i] = mid[i] - mult * sd
    return upper, mid, lower

def stochastic(highs: list[float], lows: list[float], closes: list[float], k_period: int = 14, d_period: int = 3) -> tuple[list[float], list[float]]:
    n = len(closes)
    k: list[float] = [NAN] * n
    for i in range(n):
        if i >= k_period - 1:
            hh = max(highs[i - k_period + 1 : i + 1]); ll = min(lows[i - k_period + 1 : i + 1])
            k[i] = 100 * (closes[i] - ll) / (hh - ll) if hh != ll else 50.0
    finite_k = [v for v in k if math.isfinite(v)]
    d_finite = sma(finite_k, d_period) if finite_k else []
    d: list[float] = [NAN] * n
    idx = 0
    for i in range(n):
        if math.isfinite(k[i]):
            d[i] = d_finite[idx] if idx < len(d_finite) else NAN
            idx += 1
    return k, d

def donchian(highs: list[float], lows: list[float], period: int = 20) -> tuple[list[float], list[float]]:
    n = len(highs)
    upper: list[float] = [NAN] * n; lower: list[float] = [NAN] * n
    for i in range(n):
        if i >= period - 1:
            upper[i] = max(highs[i - period + 1 : i + 1])
            lower[i] = min(lows[i - period + 1 : i + 1])
    return upper, lower

def supertrend(highs: list[float], lows: list[float], closes: list[float], period: int = 10, mult: float = 3.0) -> tuple[list[float], list[int]]:
    a = atr(highs, lows, closes, period)
    n = len(closes)
    direction: list[int] = [0] * n  # 1 = uptrend, -1 = downtrend
    st: list[float] = [NAN] * n
    prev_dir = 1
    for i in range(n):
        if not math.isfinite(a[i]):
            continue
        basic_ub = (highs[i] + lows[i]) / 2 + mult * a[i]
        basic_lb = (highs[i] + lows[i]) / 2 - mult * a[i]
        if i == 0 or not math.isfinite(st[i - 1]):
            st[i] = basic_lb; prev_dir = 1
        else:
            if prev_dir == 1:
                st[i] = basic_lb if closes[i - 1] > st[i - 1] else st[i - 1]
                if closes[i] < st[i]:
                    prev_dir = -1; st[i] = basic_ub
            else:
                st[i] = basic_ub if closes[i - 1] < st[i - 1] else st[i - 1]
                if closes[i] > st[i]:
                    prev_dir = 1; st[i] = basic_lb
        direction[i] = prev_dir
    return st, direction

def swings(highs: list[float], lows: list[float], left: int = 3, right: int = 3) -> tuple[list[int], list[int]]:
    """Confirmed swing highs/lows (no look-ahead: index i confirmed only at i+right)."""
    n = len(highs)
    sh: list[int] = []; sl: list[int] = []
    for i in range(left, n - right):
        if all(highs[i] >= highs[i - j] for j in range(1, left + 1)) and all(highs[i] >= highs[i + j] for j in range(1, right + 1)):
            sh.append(i)
        if all(lows[i] <= lows[i - j] for j in range(1, left + 1)) and all(lows[i] <= lows[i + j] for j in range(1, right + 1)):
            sl.append(i)
    return sh, sl

def last_finite(series: list[float]) -> float:
    for v in reversed(series):
        if math.isfinite(v):
            return v
    return NAN
