package com.example.domain.quant

import com.example.domain.model.Candle
import kotlin.math.abs
import kotlin.math.atan
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sqrt

enum class SlopeDirection {
    UP, DOWN, FLAT
}

enum class TrendClassification {
    STRONG_UP, UP, SIDEWAYS, DOWN, STRONG_DOWN
}

data class MacdSeries(
    val macdLine: List<Double>,
    val signalLine: List<Double>,
    val histogram: List<Double>
)

data class BollingerSeries(
    val upper: List<Double>,
    val middle: List<Double>,
    val lower: List<Double>
)

data class StochasticResult(
    val k: List<Double>,
    val d: List<Double>
)

data class IchimokuSeries(
    val tenkanSen: List<Double>,
    val kijunSen: List<Double>,
    val senkouSpanA: List<Double>,
    val senkouSpanB: List<Double>
)

data class EmaSlopeAtrAnalysis(
    val fastEma: List<Double>,
    val slowEma: List<Double>,
    val atr: List<Double>,
    val normalizedSlopeSeries: List<Double>,
    val slopeDirection: SlopeDirection,
    val slopeStrength: Double,
    val slopeAcceleration: Double,
    val slopeReversal: String,
    val atrNormalized: Double,
    val trendClassification: TrendClassification,
    val trendMomentum: Double,
    val buySignals: List<Int>,
    val sellSignals: List<Int>
)

data class IndicatorBundle(
    val ema9: List<Double>,
    val ema21: List<Double>,
    val ema50: List<Double>,
    val sma20: List<Double>,
    val rsi14: List<Double>,
    val macd: MacdSeries,
    val atr14: List<Double>,
    val adx14: List<Double>,
    val bollinger: BollingerSeries,
    val stochastic: StochasticResult,
    val parabolicSar: List<Double>,
    val ichimoku: IchimokuSeries,
    val vwap: List<Double>,
    val emaSlopeAtr: EmaSlopeAtrAnalysis
)

object TechnicalIndicators {

    fun ema(values: List<Double>, period: Int): List<Double> {
        if (values.isEmpty()) return emptyList()
        val k = 2.0 / (period + 1)
        val out = MutableList(values.size) { values[0] }
        var prev = values[0]
        for (i in 1 until values.size) {
            prev = values[i] * k + prev * (1.0 - k)
            out[i] = prev
        }
        return out
    }

    fun sma(values: List<Double>, period: Int): List<Double> {
        if (values.isEmpty()) return emptyList()
        val out = MutableList(values.size) { values[0] }
        var sum = 0.0
        for (i in values.indices) {
            sum += values[i]
            if (i >= period) sum -= values[i - period]
            val count = min(i + 1, period)
            out[i] = sum / count
        }
        return out
    }

    fun rsi(closes: List<Double>, period: Int = 14): List<Double> {
        if (closes.size < 2) return List(closes.size) { 50.0 }
        val out = MutableList(closes.size) { 50.0 }
        var avgGain = 0.0
        var avgLoss = 0.0
        for (i in 1 until closes.size) {
            val change = closes[i] - closes[i - 1]
            val gain = max(0.0, change)
            val loss = max(0.0, -change)
            if (i <= period) {
                avgGain += gain / period
                avgLoss += loss / period
                if (i == period) {
                    val rs = if (avgLoss == 0.0) 100.0 else avgGain / avgLoss
                    out[i] = 100.0 - (100.0 / (1.0 + rs))
                }
            } else {
                avgGain = ((avgGain * (period - 1)) + gain) / period
                avgLoss = ((avgLoss * (period - 1)) + loss) / period
                val rs = if (avgLoss == 0.0) 100.0 else avgGain / avgLoss
                out[i] = 100.0 - (100.0 / (1.0 + rs))
            }
        }
        return out
    }

    fun macd(closes: List<Double>, fast: Int = 12, slow: Int = 26, signal: Int = 9): MacdSeries {
        if (closes.isEmpty()) return MacdSeries(emptyList(), emptyList(), emptyList())
        val fastEma = ema(closes, fast)
        val slowEma = ema(closes, slow)
        val macdLine = closes.indices.map { fastEma[it] - slowEma[it] }
        val signalLine = ema(macdLine, signal)
        val hist = closes.indices.map { macdLine[it] - signalLine[it] }
        return MacdSeries(macdLine, signalLine, hist)
    }

    fun atr(candles: List<Candle>, period: Int = 14): List<Double> {
        if (candles.isEmpty()) return emptyList()
        val tr = MutableList(candles.size) { candles[0].high - candles[0].low }
        for (i in 1 until candles.size) {
            val c = candles[i]
            val prevClose = candles[i - 1].close
            tr[i] = max(
                c.high - c.low,
                max(abs(c.high - prevClose), abs(c.low - prevClose))
            )
        }
        val out = MutableList(candles.size) { tr[0] }
        var prevAtr = tr.take(min(period, tr.size)).average()
        for (i in candles.indices) {
            if (i < period) {
                out[i] = tr.subList(0, i + 1).average()
            } else {
                prevAtr = ((prevAtr * (period - 1)) + tr[i]) / period
                out[i] = prevAtr
            }
        }
        return out
    }

    fun adx(candles: List<Candle>, period: Int = 14): List<Double> {
        if (candles.size < 3) return List(candles.size) { 20.0 }
        val atrList = atr(candles, period)
        val plusDm = MutableList(candles.size) { 0.0 }
        val minusDm = MutableList(candles.size) { 0.0 }
        for (i in 1 until candles.size) {
            val upMove = candles[i].high - candles[i - 1].high
            val downMove = candles[i - 1].low - candles[i].low
            plusDm[i] = if (upMove > downMove && upMove > 0) upMove else 0.0
            minusDm[i] = if (downMove > upMove && downMove > 0) downMove else 0.0
        }
        val smPlus = ema(plusDm, period)
        val smMinus = ema(minusDm, period)
        val dx = candles.indices.map { i ->
            val a = atrList[i].coerceAtLeast(1e-9)
            val pDi = 100.0 * (smPlus[i] / a)
            val mDi = 100.0 * (smMinus[i] / a)
            val sum = (pDi + mDi).coerceAtLeast(1e-9)
            100.0 * abs(pDi - mDi) / sum
        }
        return ema(dx, period)
    }

    fun bollingerBands(closes: List<Double>, period: Int = 20, mult: Double = 2.0): BollingerSeries {
        if (closes.isEmpty()) return BollingerSeries(emptyList(), emptyList(), emptyList())
        val mid = sma(closes, period)
        val upper = MutableList(closes.size) { closes[0] }
        val lower = MutableList(closes.size) { closes[0] }
        for (i in closes.indices) {
            val start = max(0, i - period + 1)
            val slice = closes.subList(start, i + 1)
            val mean = mid[i]
            val variance = slice.sumOf { (it - mean) * (it - mean) } / slice.size
            val sd = sqrt(variance)
            upper[i] = mean + mult * sd
            lower[i] = mean - mult * sd
        }
        return BollingerSeries(upper, mid, lower)
    }

    fun stochastic(candles: List<Candle>, kPeriod: Int = 14, dPeriod: Int = 3): StochasticResult {
        if (candles.isEmpty()) return StochasticResult(emptyList(), emptyList())
        val kList = MutableList(candles.size) { 50.0 }
        for (i in candles.indices) {
            val start = max(0, i - kPeriod + 1)
            var highest = Double.MIN_VALUE
            var lowest = Double.MAX_VALUE
            for (j in start..i) {
                highest = max(highest, candles[j].high)
                lowest = min(lowest, candles[j].low)
            }
            val range = (highest - lowest).coerceAtLeast(1e-9)
            kList[i] = ((candles[i].close - lowest) / range) * 100.0
        }
        val dList = sma(kList, dPeriod)
        return StochasticResult(kList, dList)
    }

    fun parabolicSar(candles: List<Candle>, step: Double = 0.02, maxAf: Double = 0.2): List<Double> {
        if (candles.size < 2) return candles.map { it.low }
        val sar = MutableList(candles.size) { candles[0].low }
        var isLong = candles[1].close >= candles[0].close
        var af = step
        var ep = if (isLong) candles[0].high else candles[0].low
        sar[0] = if (isLong) candles[0].low else candles[0].high

        for (i in 1 until candles.size) {
            val prevSar = sar[i - 1]
            var nextSar = prevSar + af * (ep - prevSar)
            if (isLong) {
                nextSar = min(nextSar, candles[i - 1].low)
                if (i >= 2) nextSar = min(nextSar, candles[i - 2].low)
                if (candles[i].low < nextSar) {
                    isLong = false
                    nextSar = ep
                    ep = candles[i].low
                    af = step
                } else if (candles[i].high > ep) {
                    ep = candles[i].high
                    af = min(maxAf, af + step)
                }
            } else {
                nextSar = max(nextSar, candles[i - 1].high)
                if (i >= 2) nextSar = max(nextSar, candles[i - 2].high)
                if (candles[i].high > nextSar) {
                    isLong = true
                    nextSar = ep
                    ep = candles[i].high
                    af = step
                } else if (candles[i].low < ep) {
                    ep = candles[i].low
                    af = min(maxAf, af + step)
                }
            }
            sar[i] = nextSar
        }
        return sar
    }

    fun ichimoku(candles: List<Candle>): IchimokuSeries {
        fun midpoint(idx: Int, len: Int): Double {
            val start = max(0, idx - len + 1)
            var hi = Double.MIN_VALUE
            var lo = Double.MAX_VALUE
            for (j in start..idx) {
                hi = max(hi, candles[j].high)
                lo = min(lo, candles[j].low)
            }
            return (hi + lo) / 2.0
        }
        val tenkan = candles.indices.map { midpoint(it, 9) }
        val kijun = candles.indices.map { midpoint(it, 26) }
        val spanA = candles.indices.map { (tenkan[it] + kijun[it]) / 2.0 }
        val spanB = candles.indices.map { midpoint(it, 52) }
        return IchimokuSeries(tenkan, kijun, spanA, spanB)
    }

    fun vwap(candles: List<Candle>): List<Double> {
        if (candles.isEmpty()) return emptyList()
        val out = MutableList(candles.size) { candles[0].close }
        var cumPv = 0.0
        var cumV = 0.0
        for (i in candles.indices) {
            val c = candles[i]
            val typical = (c.high + c.low + c.close) / 3.0
            val v = c.volume.coerceAtLeast(1.0)
            cumPv += typical * v
            cumV += v
            out[i] = cumPv / cumV
        }
        return out
    }

    /**
     * Special Indicator: EMA SLOPE + ATR ANALYSIS
     * Computes Fast/Slow EMA slope, 2nd derivative acceleration, ATR normalization,
     * reversal detection, trend classification, and entry signal markers.
     */
    fun analyzeEmaSlopeAtr(candles: List<Candle>, fastPeriod: Int = 9, slowPeriod: Int = 21): EmaSlopeAtrAnalysis {
        if (candles.size < 5) {
            val closes = candles.map { it.close }
            return EmaSlopeAtrAnalysis(
                fastEma = closes,
                slowEma = closes,
                atr = List(candles.size) { 1.0 },
                normalizedSlopeSeries = List(candles.size) { 0.0 },
                slopeDirection = SlopeDirection.FLAT,
                slopeStrength = 0.0,
                slopeAcceleration = 0.0,
                slopeReversal = "NONE",
                atrNormalized = 0.0,
                trendClassification = TrendClassification.SIDEWAYS,
                trendMomentum = 0.0,
                buySignals = emptyList(),
                sellSignals = emptyList()
            )
        }
        val closes = candles.map { it.close }
        val fast = ema(closes, fastPeriod)
        val slow = ema(closes, slowPeriod)
        val atrList = atr(candles, 14)

        val normSlope = MutableList(candles.size) { 0.0 }
        for (i in 1 until candles.size) {
            val rawSlope = fast[i] - fast[i - 1]
            val safeAtr = atrList[i].coerceAtLeast(closes[i] * 0.0001)
            normSlope[i] = rawSlope / safeAtr
        }

        val lastIdx = candles.lastIndex
        val currentNorm = normSlope[lastIdx]
        val prevNorm = normSlope[lastIdx - 1]
        val accel = currentNorm - prevNorm

        val direction = when {
            currentNorm > 0.06 -> SlopeDirection.UP
            currentNorm < -0.06 -> SlopeDirection.DOWN
            else -> SlopeDirection.FLAT
        }

        val angleDeg = Math.toDegrees(atan(currentNorm * 2.5))
        val strength = (abs(currentNorm) * 100.0).coerceIn(0.0, 100.0)
        val reversal = when {
            prevNorm < -0.04 && currentNorm > 0.04 -> "BULLISH_REVERSAL"
            prevNorm > 0.04 && currentNorm < -0.04 -> "BEARISH_REVERSAL"
            else -> "NONE"
        }

        val spreadFastSlow = (fast[lastIdx] - slow[lastIdx]) / atrList[lastIdx].coerceAtLeast(1e-9)
        val trendClass = when {
            currentNorm > 0.18 && spreadFastSlow > 0.25 -> TrendClassification.STRONG_UP
            currentNorm > 0.05 && fast[lastIdx] > slow[lastIdx] -> TrendClassification.UP
            currentNorm < -0.18 && spreadFastSlow < -0.25 -> TrendClassification.STRONG_DOWN
            currentNorm < -0.05 && fast[lastIdx] < slow[lastIdx] -> TrendClassification.DOWN
            else -> TrendClassification.SIDEWAYS
        }
        val momentumScore = ((currentNorm * 45.0) + (accel * 30.0) + (spreadFastSlow * 25.0))
            .coerceIn(-100.0, 100.0)

        val buys = mutableListOf<Int>()
        val sells = mutableListOf<Int>()
        for (i in 2 until candles.size) {
            val bullCross = fast[i - 1] <= slow[i - 1] && fast[i] > slow[i]
            val bullSlopeFlip = normSlope[i - 1] <= 0.05 && normSlope[i] > 0.08 && fast[i] > slow[i]
            if (bullCross || bullSlopeFlip) buys.add(i)

            val bearCross = fast[i - 1] >= slow[i - 1] && fast[i] < slow[i]
            val bearSlopeFlip = normSlope[i - 1] >= -0.05 && normSlope[i] < -0.08 && fast[i] < slow[i]
            if (bearCross || bearSlopeFlip) sells.add(i)
        }

        return EmaSlopeAtrAnalysis(
            fastEma = fast,
            slowEma = slow,
            atr = atrList,
            normalizedSlopeSeries = normSlope,
            slopeDirection = direction,
            slopeStrength = strength,
            slopeAcceleration = accel,
            slopeReversal = reversal,
            atrNormalized = (atrList[lastIdx] / closes[lastIdx].coerceAtLeast(1e-9)) * 100.0,
            trendClassification = trendClass,
            trendMomentum = momentumScore,
            buySignals = buys,
            sellSignals = sells
        )
    }

    fun computeAll(candles: List<Candle>): IndicatorBundle {
        val closes = candles.map { it.close }
        return IndicatorBundle(
            ema9 = ema(closes, 9),
            ema21 = ema(closes, 21),
            ema50 = ema(closes, 50),
            sma20 = sma(closes, 20),
            rsi14 = rsi(closes, 14),
            macd = macd(closes),
            atr14 = atr(candles, 14),
            adx14 = adx(candles, 14),
            bollinger = bollingerBands(closes),
            stochastic = stochastic(candles),
            parabolicSar = parabolicSar(candles),
            ichimoku = ichimoku(candles),
            vwap = vwap(candles),
            emaSlopeAtr = analyzeEmaSlopeAtr(candles)
        )
    }
}
