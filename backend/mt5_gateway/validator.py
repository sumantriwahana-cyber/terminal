from __future__ import annotations

import math
import time
from dataclasses import dataclass, asdict
from threading import Lock
from typing import Any


@dataclass(frozen=True)
class ValidatedTick:
    symbol: str
    bid: float
    ask: float
    last: float
    spread: float
    tick_volume: float
    real_volume: float
    timestamp_ms: int
    latency_ms: int
    provider: str
    market_session: str
    market_status: str

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


@dataclass(frozen=True)
class ValidatedCandle:
    time: int  # open timestamp in ms
    open: float
    high: float
    low: float
    close: float
    volume: float

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


@dataclass
class ValidationTelemetry:
    accepted_ticks: int = 0
    duplicate_ticks_filtered: int = 0
    out_of_order_ticks_handled: int = 0
    anomalous_ticks_rejected: int = 0
    missing_candle_gaps_detected: int = 0

    def to_dict(self) -> dict[str, int]:
        return asdict(self)


TIMEFRAME_DURATION_MS: dict[str, int] = {
    "M1": 60_000,
    "M5": 300_000,
    "M15": 900_000,
    "M30": 1_800_000,
    "H1": 3_600_000,
    "H4": 14_400_000,
    "D1": 86_400_000,
    "W1": 604_800_000,
    "MN1": 2_592_000_000,
}


class MarketDataValidator:
    """
    Stateful market data validator ensuring tick integrity across providers:
    - Rejects non-finite, zero/negative prices, or crossed markets (ask < bid)
    - Rejects excessive spread anomalies (> max_spread_pct)
    - Rejects out-of-order ticks (timestamp_ms < last_ts)
    - Filters exact duplicate ticks (same symbol, bid, ask, timestamp_ms)
    - Rejects extreme single-tick price spikes (> max_tick_jump_pct)
    - Detects missing candle gaps on historical OHLC sequences
    """

    def __init__(self, max_spread_pct: float = 5.0, max_tick_jump_pct: float = 15.0) -> None:
        self.max_spread_pct = max_spread_pct
        self.max_tick_jump_pct = max_tick_jump_pct
        self._lock = Lock()
        self._last_ticks: dict[str, ValidatedTick] = {}
        self.telemetry = ValidationTelemetry()

    def validate_tick(
        self,
        expected_symbol: str,
        symbol: str,
        bid: float,
        ask: float,
        last: float | None,
        tick_volume: float,
        real_volume: float,
        timestamp_ms: int,
        provider: str,
        market_session: str = "GLOBAL",
        market_status: str = "OPEN",
        received_ms: int | None = None,
    ) -> tuple[ValidatedTick | None, str | None]:
        recv_ms = received_ms if received_ms is not None else int(time.time() * 1000)

        if symbol.strip().upper() != expected_symbol.strip().upper():
            with self._lock:
                self.telemetry.anomalous_ticks_rejected += 1
            return None, "SYMBOL_MISMATCH"

        if not (math.isfinite(bid) and math.isfinite(ask)):
            with self._lock:
                self.telemetry.anomalous_ticks_rejected += 1
            return None, "NON_FINITE_PRICE"

        if bid <= 0.0 or ask <= 0.0 or ask < bid:
            with self._lock:
                self.telemetry.anomalous_ticks_rejected += 1
            return None, "INVALID_BID_ASK"

        mid = (bid + ask) / 2.0
        resolved_last = last if (last is not None and math.isfinite(last) and last > 0.0) else mid
        spread = ask - bid
        spread_pct = (spread / mid) * 100.0
        if spread_pct > self.max_spread_pct:
            with self._lock:
                self.telemetry.anomalous_ticks_rejected += 1
            return None, "EXCESSIVE_SPREAD"

        if timestamp_ms <= 0:
            with self._lock:
                self.telemetry.anomalous_ticks_rejected += 1
            return None, "INVALID_TIMESTAMP"

        sym_key = expected_symbol.strip().upper()
        with self._lock:
            prev = self._last_ticks.get(sym_key)
            if prev is not None:
                if timestamp_ms < prev.timestamp_ms:
                    self.telemetry.out_of_order_ticks_handled += 1
                    return None, "OUT_OF_ORDER_TICK"

                if (
                    timestamp_ms == prev.timestamp_ms
                    and bid == prev.bid
                    and ask == prev.ask
                ):
                    self.telemetry.duplicate_ticks_filtered += 1
                    return None, "DUPLICATE_TICK"

                # Guard against sudden cross-provider or corrupt feed spike
                if prev.last > 0.0:
                    jump_pct = (abs(resolved_last - prev.last) / prev.last) * 100.0
                    # Allow larger moves if previous tick was very old (> 1 hour)
                    if (timestamp_ms - prev.timestamp_ms) < 3_600_000 and jump_pct > self.max_tick_jump_pct:
                        self.telemetry.anomalous_ticks_rejected += 1
                        return None, "PRICE_SPIKE_ANOMALY"

            latency_ms = max(0, min(60_000, recv_ms - timestamp_ms))
            validated = ValidatedTick(
                symbol=sym_key,
                bid=bid,
                ask=ask,
                last=resolved_last,
                spread=spread,
                tick_volume=max(0.0, float(tick_volume)) if math.isfinite(tick_volume) else 0.0,
                real_volume=max(0.0, float(real_volume)) if math.isfinite(real_volume) else 0.0,
                timestamp_ms=int(timestamp_ms),
                latency_ms=latency_ms,
                provider=provider,
                market_session=market_session,
                market_status=market_status,
            )
            self._last_ticks[sym_key] = validated
            self.telemetry.accepted_ticks += 1
            return validated, None

    def validate_candles(
        self, candles: list[dict[str, Any]], timeframe: str
    ) -> tuple[list[ValidatedCandle], int]:
        cleaned: list[ValidatedCandle] = []
        seen_times: set[int] = set()
        for row in candles:
            try:
                t = int(row["time"])
                o = float(row["open"])
                h = float(row["high"])
                l = float(row["low"])
                c = float(row["close"])
                v = float(row.get("volume", 0.0))
            except (KeyError, TypeError, ValueError):
                continue

            if t <= 0 or t in seen_times:
                continue
            if not all(math.isfinite(x) and x > 0.0 for x in (o, h, l, c)):
                continue
            if h < max(o, c) or l > min(o, c) or h < l:
                continue

            seen_times.add(t)
            cleaned.append(ValidatedCandle(t, o, h, l, c, max(0.0, v) if math.isfinite(v) else 0.0))

        cleaned.sort(key=lambda item: item.time)
        gaps = self.detect_missing_candle_gaps(cleaned, timeframe)
        if gaps > 0:
            with self._lock:
                self.telemetry.missing_candle_gaps_detected += gaps
        return cleaned, gaps

    @staticmethod
    def detect_missing_candle_gaps(candles: list[ValidatedCandle], timeframe: str) -> int:
        if len(candles) < 2:
            return 0
        expected_ms = TIMEFRAME_DURATION_MS.get(timeframe.upper(), 900_000)
        gaps = 0
        for i in range(1, len(candles)):
            diff = candles[i].time - candles[i - 1].time
            if diff > expected_ms * 1.5:
                gaps += 1
        return gaps
