package com.example.domain.quant

import com.example.domain.model.Candle
import com.example.domain.model.Timeframe
import kotlin.math.abs
import kotlin.math.exp
import kotlin.math.max
import kotlin.math.min

enum class SignalAction {
    BUY, SELL, WAIT
}

enum class MarketRegime {
    TRENDING_BULL,
    TRENDING_BEAR,
    SIDEWAYS_RANGE,
    HIGH_VOLATILITY,
    LOW_VOLATILITY
}

data class MultiTimeframeRow(
    val timeframe: Timeframe,
    val bias: String, // BULLISH, BEARISH, NEUTRAL
    val trendStrength: Double,
    val emaSlopeNorm: Double,
    val rsi: Double
)

data class MultiTimeframeSummary(
    val rows: List<MultiTimeframeRow>,
    val overallScore: Double, // -100..+100
    val hasConflict: Boolean,
    val conflictWarning: String?
)

data class QuantumSignal(
    val symbol: String,
    val timeframe: Timeframe,
    val action: SignalAction,
    val regime: MarketRegime,
    val confidencePct: Double,
    val trendStrengthPct: Double,
    val momentumStrengthPct: Double,
    val volatilityLevel: String,
    val bullishProbPct: Double,
    val bearishProbPct: Double,
    val outOfSampleAccuracyPct: Double,
    val riskRewardRatio: Double,
    val entryPrice: Double,
    val stopLoss: Double,
    val takeProfit: Double,
    val atrValue: Double,
    val rsiValue: Double,
    val adxValue: Double,
    val macdHist: Double,
    val reasons: List<String>,
    val timestampMs: Long
)

object HybridAiEngine {

    /**
     * Evaluates a single timeframe's candles for the Multi-Timeframe Matrix.
     */
    fun evaluateTimeframeRow(timeframe: Timeframe, candles: List<Candle>): MultiTimeframeRow {
        if (candles.size < 25) {
            return MultiTimeframeRow(timeframe, "NEUTRAL", 0.0, 0.0, 50.0)
        }
        val bundle = TechnicalIndicators.computeAll(candles)
        val idx = candles.lastIndex
        val slope = bundle.emaSlopeAtr.normalizedSlopeSeries[idx]
        val fast = bundle.emaSlopeAtr.fastEma[idx]
        val slow = bundle.emaSlopeAtr.slowEma[idx]
        val rsi = bundle.rsi14[idx]
        val adx = bundle.adx14[idx]

        val bias = when {
            fast > slow && slope > 0.03 && rsi > 48.0 -> "BULLISH"
            fast < slow && slope < -0.03 && rsi < 52.0 -> "BEARISH"
            else -> "NEUTRAL"
        }
        val strength = ((abs(slope) * 180.0) + adx * 0.8).coerceIn(5.0, 100.0)
        return MultiTimeframeRow(
            timeframe = timeframe,
            bias = bias,
            trendStrength = strength,
            emaSlopeNorm = slope,
            rsi = rsi
        )
    }

    fun summarizeMultiTimeframe(rows: List<MultiTimeframeRow>): MultiTimeframeSummary {
        if (rows.isEmpty()) {
            return MultiTimeframeSummary(emptyList(), 0.0, false, null)
        }
        val weights = mapOf(
            Timeframe.M1 to 0.5,
            Timeframe.M5 to 0.8,
            Timeframe.M15 to 1.2,
            Timeframe.M30 to 1.4,
            Timeframe.H1 to 2.0,
            Timeframe.H4 to 2.5,
            Timeframe.D1 to 3.0
        )
        var weightedSum = 0.0
        var totalWeight = 0.0
        for (r in rows) {
            val w = weights[r.timeframe] ?: 1.0
            val dir = when (r.bias) {
                "BULLISH" -> 1.0
                "BEARISH" -> -1.0
                else -> 0.0
            }
            weightedSum += dir * r.trendStrength * w
            totalWeight += w
        }
        val score = if (totalWeight > 0) (weightedSum / totalWeight).coerceIn(-100.0, 100.0) else 0.0

        val lower = rows.filter { it.timeframe in listOf(Timeframe.M1, Timeframe.M5, Timeframe.M15) }
        val higher = rows.filter { it.timeframe in listOf(Timeframe.H1, Timeframe.H4, Timeframe.D1) }
        val lowerBull = lower.count { it.bias == "BULLISH" } > lower.count { it.bias == "BEARISH" } && lower.any { it.bias == "BULLISH" }
        val lowerBear = lower.count { it.bias == "BEARISH" } > lower.count { it.bias == "BULLISH" } && lower.any { it.bias == "BEARISH" }
        val higherBull = higher.count { it.bias == "BULLISH" } > higher.count { it.bias == "BEARISH" } && higher.any { it.bias == "BULLISH" }
        val higherBear = higher.count { it.bias == "BEARISH" } > higher.count { it.bias == "BULLISH" } && higher.any { it.bias == "BEARISH" }

        val conflict = (lowerBull && higherBear) || (lowerBear && higherBull)
        val warning = when {
            lowerBull && higherBear -> "Timeframe Conflict: Intraday (M1-M15) is Bullish against Bearish Primary/Major (H1-D1) trend."
            lowerBear && higherBull -> "Timeframe Conflict: Intraday (M1-M15) is Bearish against Bullish Primary/Major (H1-D1) trend."
            else -> null
        }
        return MultiTimeframeSummary(rows, score, conflict, warning)
    }

    /**
     * Hybrid Rule-Based + Walk-Forward ML + Signal Fusion Engine.
     * Strictly causal: features at bar t predict t+1 return sign without look-ahead bias.
     */
    fun generateFusedSignal(
        symbol: String,
        timeframe: Timeframe,
        candles: List<Candle>,
        bundle: IndicatorBundle,
        mtfSummary: MultiTimeframeSummary?,
        slAtrMult: Double = 1.5,
        tpAtrMult: Double = 3.0
    ): QuantumSignal {
        val now = System.currentTimeMillis()
        if (candles.size < 40) {
            val price = candles.lastOrNull()?.close ?: 0.0
            return QuantumSignal(
                symbol = symbol,
                timeframe = timeframe,
                action = SignalAction.WAIT,
                regime = MarketRegime.SIDEWAYS_RANGE,
                confidencePct = 0.0,
                trendStrengthPct = 0.0,
                momentumStrengthPct = 0.0,
                volatilityLevel = "INSUFFICIENT_DATA",
                bullishProbPct = 50.0,
                bearishProbPct = 50.0,
                outOfSampleAccuracyPct = 50.0,
                riskRewardRatio = tpAtrMult / slAtrMult.coerceAtLeast(0.1),
                entryPrice = price,
                stopLoss = 0.0,
                takeProfit = 0.0,
                atrValue = 0.0,
                rsiValue = 50.0,
                adxValue = 0.0,
                macdHist = 0.0,
                reasons = listOf("Collecting sufficient historical candles (${candles.size}/40)..."),
                timestampMs = now
            )
        }

        val last = candles.lastIndex
        val close = candles[last].close
        val atrVal = bundle.atr14[last].coerceAtLeast(close * 0.0005)
        val rsiVal = bundle.rsi14[last]
        val adxVal = bundle.adx14[last]
        val macdHist = bundle.macd.histogram[last]
        val slopeAtr = bundle.emaSlopeAtr

        // --- A. RULE-BASED SCORE (-100 .. +100) ---
        var ruleScore = 0.0
        val reasons = mutableListOf<String>()

        if (slopeAtr.fastEma[last] > slopeAtr.slowEma[last]) {
            ruleScore += 22.0
            reasons.add("EMA(9) > EMA(21) bullish structure")
        } else {
            ruleScore -= 22.0
            reasons.add("EMA(9) < EMA(21) bearish structure")
        }

        val normSlope = slopeAtr.normalizedSlopeSeries[last]
        if (normSlope > 0.08) {
            ruleScore += 24.0
            reasons.add("Positive ATR-normalized EMA slope (${String.format("%.2f", normSlope)})")
        } else if (normSlope < -0.08) {
            ruleScore -= 24.0
            reasons.add("Negative ATR-normalized EMA slope (${String.format("%.2f", normSlope)})")
        }

        when {
            rsiVal in 52.0..70.0 -> {
                ruleScore += 16.0
                reasons.add("RSI bullish momentum (${String.format("%.1f", rsiVal)})")
            }
            rsiVal in 30.0..48.0 -> {
                ruleScore -= 16.0
                reasons.add("RSI bearish momentum (${String.format("%.1f", rsiVal)})")
            }
            rsiVal > 75.0 -> {
                ruleScore -= 8.0
                reasons.add("RSI overbought caution (${String.format("%.1f", rsiVal)})")
            }
            rsiVal < 25.0 -> {
                ruleScore += 8.0
                reasons.add("RSI oversold bounce watch (${String.format("%.1f", rsiVal)})")
            }
        }

        if (macdHist > 0) ruleScore += 14.0 else ruleScore -= 14.0
        if (close > bundle.vwap[last]) ruleScore += 12.0 else ruleScore -= 12.0
        if (close > bundle.parabolicSar[last]) ruleScore += 12.0 else ruleScore -= 12.0

        // Market Structure (HH/HL vs LH/LL over last 20 bars)
        val lookbackStart = max(0, last - 20)
        val midPoint = (lookbackStart + last) / 2
        val firstHalfHigh = candles.subList(lookbackStart, midPoint + 1).maxOf { it.high }
        val secondHalfHigh = candles.subList(midPoint, last + 1).maxOf { it.high }
        val firstHalfLow = candles.subList(lookbackStart, midPoint + 1).minOf { it.low }
        val secondHalfLow = candles.subList(midPoint, last + 1).minOf { it.low }
        if (secondHalfHigh > firstHalfHigh && secondHalfLow > firstHalfLow) {
            ruleScore += 10.0
            reasons.add("Market structure: Higher Highs & Higher Lows")
        } else if (secondHalfHigh < firstHalfHigh && secondHalfLow < firstHalfLow) {
            ruleScore -= 10.0
            reasons.add("Market structure: Lower Highs & Lower Lows")
        }

        // --- B. WALK-FORWARD MACHINE LEARNING ENGINE (NO LOOK-AHEAD BIAS) ---
        val mlResult = runWalkForwardLogisticClassifier(candles, bundle)

        // --- C. VOLATILITY & MARKET REGIME ---
        val atrPct = (atrVal / close.coerceAtLeast(1e-9)) * 100.0
        val avgAtrPct = (bundle.atr14.takeLast(50).average() / close.coerceAtLeast(1e-9)) * 100.0
        val volRatio = atrPct / avgAtrPct.coerceAtLeast(1e-6)
        val volatilityLevel = when {
            volRatio > 1.35 -> "HIGH VOLATILITY"
            volRatio < 0.72 -> "LOW VOLATILITY"
            else -> "NORMAL VOLATILITY"
        }

        val regime = when {
            volRatio > 1.45 && adxVal < 22.0 -> MarketRegime.HIGH_VOLATILITY
            volRatio < 0.70 && adxVal < 18.0 -> MarketRegime.LOW_VOLATILITY
            adxVal >= 22.0 && ruleScore > 15.0 -> MarketRegime.TRENDING_BULL
            adxVal >= 22.0 && ruleScore < -15.0 -> MarketRegime.TRENDING_BEAR
            else -> MarketRegime.SIDEWAYS_RANGE
        }

        // --- D. SIGNAL FUSION ENGINE ---
        val mtfBiasScore = mtfSummary?.overallScore ?: 0.0
        val mlSignedScore = (mlResult.bullProb - 0.5) * 200.0 // -100..+100
        val fusedScore = (0.48 * ruleScore) + (0.32 * mlSignedScore) + (0.20 * mtfBiasScore)

        val rawBullProb = (0.5 + (fusedScore / 220.0)).coerceIn(0.08, 0.92)
        // Calibrate probability toward 0.50 using actual out-of-sample walk-forward accuracy
        val calibrationShrink = ((mlResult.outOfSampleAccuracy - 0.45) / 0.30).coerceIn(0.35, 1.0)
        val calibratedBullProb = 0.5 + (rawBullProb - 0.5) * calibrationShrink
        val bullishPct = calibratedBullProb * 100.0
        val bearishPct = 100.0 - bullishPct

        val conflictPenalty = if (mtfSummary?.hasConflict == true) 12.0 else 0.0
        val rawConfidence = (abs(calibratedBullProb - 0.5) * 200.0 + (adxVal * 0.4) - conflictPenalty)
            .coerceIn(15.0, 94.0)

        val action = when {
            mtfSummary?.hasConflict == true && rawConfidence < 62.0 -> {
                reasons.add("MTF conflict detected — holding WAIT until alignment")
                SignalAction.WAIT
            }
            fusedScore >= 24.0 && calibratedBullProb >= 0.56 -> SignalAction.BUY
            fusedScore <= -24.0 && calibratedBullProb <= 0.44 -> SignalAction.SELL
            else -> SignalAction.WAIT
        }

        val slDist = atrVal * slAtrMult
        val tpDist = atrVal * tpAtrMult
        val sl = when (action) {
            SignalAction.BUY -> (close - slDist).coerceAtLeast(0.0)
            SignalAction.SELL -> close + slDist
            SignalAction.WAIT -> (close - slDist).coerceAtLeast(0.0)
        }
        val tp = when (action) {
            SignalAction.BUY -> close + tpDist
            SignalAction.SELL -> (close - tpDist).coerceAtLeast(0.0)
            SignalAction.WAIT -> close + tpDist
        }

        reasons.add(
            "Walk-Forward ML OOS Accuracy: ${String.format("%.1f", mlResult.outOfSampleAccuracy * 100.0)}% | Regime: ${regime.name}"
        )

        return QuantumSignal(
            symbol = symbol,
            timeframe = timeframe,
            action = action,
            regime = regime,
            confidencePct = rawConfidence,
            trendStrengthPct = (adxVal * 2.0).coerceIn(5.0, 100.0),
            momentumStrengthPct = abs(slopeAtr.trendMomentum).coerceIn(0.0, 100.0),
            volatilityLevel = volatilityLevel,
            bullishProbPct = bullishPct,
            bearishProbPct = bearishPct,
            outOfSampleAccuracyPct = mlResult.outOfSampleAccuracy * 100.0,
            riskRewardRatio = tpAtrMult / slAtrMult.coerceAtLeast(0.1),
            entryPrice = close,
            stopLoss = sl,
            takeProfit = tp,
            atrValue = atrVal,
            rsiValue = rsiVal,
            adxValue = adxVal,
            macdHist = macdHist,
            reasons = reasons.take(6),
            timestampMs = now
        )
    }

    private data class MlClassifierOutput(
        val bullProb: Double,
        val outOfSampleAccuracy: Double
    )

    /**
     * Strictly causal walk-forward logistic regression trained on in-sample bars [25..split)
     * and validated out-of-sample on [split..n-2] before inferring bar [n-1].
     * Zero look-ahead bias or data leakage.
     */
    private fun runWalkForwardLogisticClassifier(
        candles: List<Candle>,
        bundle: IndicatorBundle
    ): MlClassifierOutput {
        val start = 25
        val end = candles.size - 2
        if (end - start < 15) return MlClassifierOutput(0.5, 0.52)

        fun featuresAt(i: Int): DoubleArray {
            val c = candles[i].close.coerceAtLeast(1e-9)
            val a = bundle.atr14[i].coerceAtLeast(c * 0.0001)
            val f1 = bundle.emaSlopeAtr.normalizedSlopeSeries[i].coerceIn(-3.0, 3.0)
            val f2 = ((bundle.rsi14[i] - 50.0) / 25.0).coerceIn(-2.0, 2.0)
            val f3 = ((bundle.ema9[i] - bundle.ema21[i]) / a).coerceIn(-3.0, 3.0)
            val f4 = (bundle.macd.histogram[i] / a).coerceIn(-3.0, 3.0)
            val f5 = ((c - bundle.sma20[i]) / a).coerceIn(-3.0, 3.0)
            return doubleArrayOf(1.0, f1, f2, f3, f4, f5)
        }

        val split = start + ((end - start) * 0.65).toInt()
        val weights = DoubleArray(6) { 0.0 }
        val lr = 0.06

        // Train only on in-sample window
        repeat(15) {
            for (i in start until split) {
                val x = featuresAt(i)
                val y = if (candles[i + 1].close > candles[i].close) 1.0 else 0.0
                val z = x.indices.sumOf { weights[it] * x[it] }
                val pred = 1.0 / (1.0 + exp(-z.coerceIn(-12.0, 12.0)))
                val err = y - pred
                for (k in weights.indices) {
                    weights[k] += lr * (err * x[k] - 0.01 * weights[k])
                }
            }
        }

        // Evaluate strictly out-of-sample on [split .. end]
        var correct = 0
        var total = 0
        for (i in split..end) {
            val x = featuresAt(i)
            val y = if (candles[i + 1].close > candles[i].close) 1.0 else 0.0
            val z = x.indices.sumOf { weights[it] * x[it] }
            val predProb = 1.0 / (1.0 + exp(-z.coerceIn(-12.0, 12.0)))
            val predLabel = if (predProb >= 0.5) 1.0 else 0.0
            if (predLabel == y) correct++
            total++
        }
        val oosAcc = if (total > 0) correct.toDouble() / total else 0.5

        // Infer live bar [last]
        val xLive = featuresAt(candles.lastIndex)
        val zLive = xLive.indices.sumOf { weights[it] * xLive[it] }
        val bullProb = (1.0 / (1.0 + exp(-zLive.coerceIn(-12.0, 12.0)))).coerceIn(0.15, 0.85)
        return MlClassifierOutput(bullProb, oosAcc)
    }
}
