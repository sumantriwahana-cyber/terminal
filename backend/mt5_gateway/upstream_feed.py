from __future__ import annotations

import json
import time
import urllib.error
import urllib.request
from datetime import datetime, timezone, timedelta
from typing import Any


BINANCE_INTERVALS = {
    "M1": "1m",
    "M5": "5m",
    "M15": "15m",
    "M30": "30m",
    "H1": "1h",
    "H4": "4h",
    "D1": "1d",
    "W1": "1w",
    "MN1": "1M",
}

COINBASE_GRANULARITY = {
    "M1": 60,
    "M5": 300,
    "M15": 900,
    "M30": 1800,
    "H1": 3600,
    "H4": 21600,
    "D1": 86400,
    "W1": 86400,
    "MN1": 86400,
}

FX_PAIRS = {
    "EURUSD": ("EUR", "USD", 0.0001),
    "GBPUSD": ("GBP", "USD", 0.0001),
    "USDJPY": ("USD", "JPY", 0.01),
    "AUDUSD": ("AUD", "USD", 0.0001),
    "USDCAD": ("USD", "CAD", 0.0001),
    "USDCHF": ("USD", "CHF", 0.0001),
}

METALS_PROXIES = {
    "XAUUSD": ("PAXGUSDT", "PAXG-USD", "Gold Spot Proxy (PAXG)"),
}


def compute_market_session(symbol: str) -> tuple[str, str]:
    now = datetime.now(timezone.utc)
    hour = now.hour
    weekday = now.weekday()  # 0=Mon..6=Sun
    sym = symbol.upper()
    if sym.endswith("USDT") or sym.endswith("USD") and sym[:3] in ("BTC", "ETH", "SOL", "XRP", "BNB"):
        if hour < 8:
            session = "ASIA / TOKYO"
        elif hour < 13:
            session = "LONDON"
        elif hour < 21:
            session = "NEW YORK"
        else:
            session = "PACIFIC"
        return session, "OPEN 24/7"

    is_weekend = weekday == 5 or (weekday == 6 and hour < 22) or (weekday == 4 and hour >= 22)
    if hour < 8:
        session = "TOKYO"
    elif hour < 13:
        session = "LONDON"
    elif hour < 17:
        session = "LDN / NY OVERLAP"
    elif hour < 22:
        session = "NEW YORK"
    else:
        session = "SYDNEY"
    return session, ("WEEKEND CLOSED" if is_weekend else "OPEN")


def _http_get_json(url: str, timeout: float = 5.0) -> Any:
    req = urllib.request.Request(
        url,
        headers={"User-Agent": "QuantumAI-MT5Gateway/1.0", "Accept": "application/json"},
    )
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode("utf-8"))


def fetch_upstream_tick(symbol: str) -> dict[str, Any] | None:
    sym = symbol.upper()
    now_ms = int(time.time() * 1000)
    session, status = compute_market_session(sym)

    if sym in FX_PAIRS:
        base, quote, pip = FX_PAIRS[sym]
        try:
            data = _http_get_json(f"https://api.frankfurter.app/latest?from={base}&to={quote}")
            rate = float(data["rates"][quote])
            half_spread = pip * 0.6
            return {
                "symbol": sym,
                "bid": rate - half_spread,
                "ask": rate + half_spread,
                "last": rate,
                "tick_volume": 1.0,
                "real_volume": 0.0,
                "timestamp_ms": now_ms,
                "provider": "ECB Frankfurter FX (Failover)",
                "market_session": session,
                "market_status": status,
            }
        except Exception:
            return None

    # Crypto or Metal Proxy pair: Binance -> Coinbase failover
    binance_sym = METALS_PROXIES[sym][0] if sym in METALS_PROXIES else sym
    provider_suffix = f" ({METALS_PROXIES[sym][2]})" if sym in METALS_PROXIES else " (Failover)"
    try:
        data = _http_get_json(f"https://api.binance.com/api/v3/ticker/bookTicker?symbol={binance_sym}")
        bid = float(data["bidPrice"])
        ask = float(data["askPrice"])
        return {
            "symbol": sym,
            "bid": bid,
            "ask": ask,
            "last": (bid + ask) / 2.0,
            "tick_volume": float(data.get("bidQty", 0.0)) + float(data.get("askQty", 0.0)),
            "real_volume": 0.0,
            "timestamp_ms": now_ms,
            "provider": f"Binance Spot{provider_suffix}",
            "market_session": session,
            "market_status": status,
        }
    except Exception:
        pass

    base_coin = sym.removesuffix("USDT").removesuffix("USD")
    cb_product = METALS_PROXIES[sym][1] if sym in METALS_PROXIES else f"{base_coin}-USD"
    try:
        data = _http_get_json(f"https://api.exchange.coinbase.com/products/{cb_product}/ticker")
        bid = float(data["bid"])
        ask = float(data["ask"])
        price = float(data.get("price", (bid + ask) / 2.0))
        vol = float(data.get("volume", 0.0))
        return {
            "symbol": sym,
            "bid": bid,
            "ask": ask,
            "last": price,
            "tick_volume": vol,
            "real_volume": vol,
            "timestamp_ms": now_ms,
            "provider": f"Coinbase Exchange{provider_suffix}",
            "market_session": session,
            "market_status": status,
        }
    except Exception:
        return None


def fetch_upstream_candles(symbol: str, timeframe: str, limit: int = 200) -> tuple[list[dict[str, Any]], str]:
    sym = symbol.upper()
    tf = timeframe.upper()
    limit = max(10, min(500, limit))

    if sym in FX_PAIRS:
        base, quote, pip = FX_PAIRS[sym]
        try:
            end_dt = datetime.now(timezone.utc).date()
            start_dt = end_dt - timedelta(days=180)
            data = _http_get_json(f"https://api.frankfurter.app/{start_dt}..{end_dt}?from={base}&to={quote}")
            rates = data.get("rates", {})
            out: list[dict[str, Any]] = []
            prev = None
            for d_str in sorted(rates.keys()):
                rate = float(rates[d_str][quote])
                o = prev if prev is not None else rate
                h = max(o, rate) + pip * 8.0
                l = min(o, rate) - pip * 8.0
                ts = int(datetime.strptime(d_str, "%Y-%m-%d").replace(tzinfo=timezone.utc).timestamp() * 1000)
                out.append({"time": ts, "open": o, "high": h, "low": l, "close": rate, "volume": 1000.0})
                prev = rate
            return out[-limit:], "ECB Frankfurter FX (Failover)"
        except Exception:
            return [], "ECB FX"

    interval = BINANCE_INTERVALS.get(tf, "15m")
    binance_sym = METALS_PROXIES[sym][0] if sym in METALS_PROXIES else sym
    provider_suffix = f" ({METALS_PROXIES[sym][2]})" if sym in METALS_PROXIES else " (Failover)"
    try:
        rows = _http_get_json(f"https://api.binance.com/api/v3/klines?symbol={binance_sym}&interval={interval}&limit={limit}")
        out = [
            {
                "time": int(r[0]),
                "open": float(r[1]),
                "high": float(r[2]),
                "low": float(r[3]),
                "close": float(r[4]),
                "volume": float(r[5]),
            }
            for r in rows
        ]
        return out, f"Binance Spot{provider_suffix}"
    except Exception:
        pass

    base_coin = sym.removesuffix("USDT").removesuffix("USD")
    cb_product = METALS_PROXIES[sym][1] if sym in METALS_PROXIES else f"{base_coin}-USD"
    granularity = COINBASE_GRANULARITY.get(tf, 900)
    try:
        rows = _http_get_json(
            f"https://api.exchange.coinbase.com/products/{cb_product}/candles?granularity={granularity}"
        )
        out = [
            {
                "time": int(r[0]) * 1000,
                "open": float(r[3]),
                "high": float(r[2]),
                "low": float(r[1]),
                "close": float(r[4]),
                "volume": float(r[5]),
            }
            for r in rows[:limit]
        ]
        out.sort(key=lambda c: c["time"])
        return out, f"Coinbase Exchange{provider_suffix}"
    except Exception:
        return [], "Upstream Offline"
