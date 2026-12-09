package com.example.domain.backtest

import com.example.domain.model.Candle
import com.example.domain.model.Timeframe
import com.example.domain.quant.TechnicalIndicators
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min

enum class BacktestStrategy(val label: String) {
    EMA_SLOPE_ATR("EMA Slope + ATR Trend"),
    RSI_MEAN_REVERSION("RSI + Bollinger Mean Reversion"),
    HYBRID_FUSION("Hybrid Multi-Factor Fusion")
}

data class BacktestConfig(
    val symbol: String,
    val timeframe: Timeframe,
    val strategy: BacktestStrategy,
    val initialCapital: Double = 10_000.0,
    val riskPerTradePct: Double = 1.0,
    val spreadBps: Double = 4.0,
    val commissionBps: Double = 4.0,
    val slippageBps: Double = 2.0,
    val slAtrMult: Double = 1.5,
    val tpAtrMult: Double = 3.0,
    val walkForwardTrainRatio: Double = 0.6
)

data class BacktestTrade(
    val index: Int,
    val side: String,
    val entryTimeMs: Long,
    val exitTimeMs: Long,
    val entryPrice: Double,
    val exitPrice: Double,
    val pnlDollar: Double,
    val exitReason: String,
    val outOfSample: Boolean
)

data class BacktestReport(
    val config: BacktestConfig,
    val totalTrades: Int,
    val winningTrades: Int,
    val losingTrades: Int,
    val winRatePct: Double,
    val profitFactor: Double,
    val maxDrawdownPct: Double,
    val recoveryFactor: Double,
    val expectedPayoff: Double,
    val netReturnPct: Double,
    val finalEquity: Double,
    val outOfSampleTrades: Int,
    val outOfSampleWinRatePct: Double,
    val equityCurve: List<Double>,
    val trades: List<BacktestTrade>,
    val disclaimer: String = "HISTORICAL WALK-FORWARD BACKTEST ONLY — NOT A GUARANTEE OF LIVE PERFORMANCE"
)

object BacktestEngine {

    fun run(candles: List<Candle>, config: BacktestConfig): BacktestReport {
        if (candles.size < 45) {
            return BacktestReport(
                config = config,
                totalTrades = 0,
                winningTrades = 0,
                losingTrades = 0,
                winRatePct = 0.0,
                profitFactor = 0.0,
                maxDrawdownPct = 0.0,
                recoveryFactor = 0.0,
                expectedPayoff = 0.0,
                netReturnPct = 0.0,
                finalEquity = config.initialCapital,
                outOfSampleTrades = 0,
                outOfSampleWinRatePct = 0.0,
                equityCurve = listOf(config.initialCapital),
                trades = emptyList()
            )
        }

        val bundle = TechnicalIndicators.computeAll(candles)
        val splitIdx = (candles.size * config.walkForwardTrainRatio).toInt().coerceIn(30, candles.size - 10)
        val costBpsTotal = (config.spreadBps + config.commissionBps + config.slippageBps) / 10_000.0

        var equity = config.initialCapital
        var peakEquity = equity
        var maxDdPct = 0.0
        val equityCurve = mutableListOf(equity)
        val trades = mutableListOf<BacktestTrade>()

        var inPosition = false
        var posSide = ""
        var entryPrice = 0.0
        var slPrice = 0.0
        var tpPrice = 0.0
        var units = 0.0
        var entryTime = 0L
        var entryIdx = 0

        for (i in 30 until candles.size) {
            val c = candles[i]
            val atr = bundle.atr14[i].coerceAtLeast(c.close * 0.0005)
            val isOos = i >= splitIdx

            if (inPosition) {
                var exitPrice: Double? = null
                var reason = ""
                if (posSide == "BUY") {
                    if (c.low <= slPrice) {
                        exitPrice = slPrice * (1.0 - costBpsTotal * 0.5)
                        reason = "SL"
                    } else if (c.high >= tpPrice) {
                        exitPrice = tpPrice * (1.0 - costBpsTotal * 0.5)
                        reason = "TP"
                    }
                } else {
                    if (c.high >= slPrice) {
                        exitPrice = slPrice * (1.0 + costBpsTotal * 0.5)
                        reason = "SL"
                    } else if (c.low <= tpPrice) {
                        exitPrice = tpPrice * (1.0 + costBpsTotal * 0.5)
                        reason = "TP"
                    }
                }

                if (exitPrice != null) {
                    val rawPnl = if (posSide == "BUY") (exitPrice - entryPrice) * units else (entryPrice - exitPrice) * units
                    val comm = (entryPrice * units + exitPrice * units) * (config.commissionBps / 10_000.0)
                    val netPnl = rawPnl - comm
                    equity += netPnl
                    peakEquity = max(peakEquity, equity)
                    val dd = if (peakEquity > 0) ((peakEquity - equity) / peakEquity) * 100.0 else 0.0
                    maxDdPct = max(maxDdPct, dd)
                    equityCurve.add(equity)
                    trades.add(
                        BacktestTrade(
                            index = trades.size + 1,
                            side = posSide,
                            entryTimeMs = entryTime,
                            exitTimeMs = c.openTimeMs,
                            entryPrice = entryPrice,
                            exitPrice = exitPrice,
                            pnlDollar = netPnl,
                            exitReason = reason,
                            outOfSample = isOos
                        )
                    )
                    inPosition = false
                }
            }

            if (!inPosition && i < candles.lastIndex) {
                val slope = bundle.emaSlopeAtr.normalizedSlopeSeries[i]
                val fast = bundle.ema9[i]
                val slow = bundle.ema21[i]
                val rsi = bundle.rsi14[i]
                val bbLower = bundle.bollinger.lower[i]
                val bbUpper = bundle.bollinger.upper[i]

                val signal = when (config.strategy) {
                    BacktestStrategy.EMA_SLOPE_ATR -> when {
                        fast > slow && slope > 0.08 -> "BUY"
                        fast < slow && slope < -0.08 -> "SELL"
                        else -> null
                    }
                    BacktestStrategy.RSI_MEAN_REVERSION -> when {
                        rsi < 34.0 && c.close <= bbLower * 1.003 -> "BUY"
                        rsi > 66.0 && c.close >= bbUpper * 0.997 -> "SELL"
                        else -> null
                    }
                    BacktestStrategy.HYBRID_FUSION -> when {
                        fast > slow && slope > 0.05 && rsi in 48.0..68.0 && bundle.macd.histogram[i] > 0 -> "BUY"
                        fast < slow && slope < -0.05 && rsi in 32.0..52.0 && bundle.macd.histogram[i] < 0 -> "SELL"
                        else -> null
                    }
                }

                if (signal != null) {
                    val slDist = atr * config.slAtrMult
                    val tpDist = atr * config.tpAtrMult
                    val riskDollars = equity * (config.riskPerTradePct / 100.0)
                    units = (riskDollars / slDist.coerceAtLeast(1e-9)).coerceAtLeast(0.0001)
                    posSide = signal
                    entryPrice = if (signal == "BUY") c.close * (1.0 + costBpsTotal * 0.5) else c.close * (1.0 - costBpsTotal * 0.5)
                    slPrice = if (signal == "BUY") entryPrice - slDist else entryPrice + slDist
                    tpPrice = if (signal == "BUY") entryPrice + tpDist else entryPrice - tpDist
                    entryTime = c.openTimeMs
                    entryIdx = i
                    inPosition = true
                }
            }
        }

        val wins = trades.filter { it.pnlDollar > 0 }
        val losses = trades.filter { it.pnlDollar <= 0 }
        val grossProfit = wins.sumOf { it.pnlDollar }
        val grossLoss = abs(losses.sumOf { it.pnlDollar })
        val profitFactor = if (grossLoss > 0.0) grossProfit / grossLoss else if (grossProfit > 0.0) 99.0 else 0.0
        val netReturnPct = ((equity - config.initialCapital) / config.initialCapital) * 100.0
        val recoveryFactor = if (maxDdPct > 0.0) netReturnPct / maxDdPct else 0.0
        val expectedPayoff = if (trades.isNotEmpty()) trades.sumOf { it.pnlDollar } / trades.size else 0.0
        val oosTrades = trades.filter { it.outOfSample }
        val oosWinRate = if (oosTrades.isNotEmpty()) {
            oosTrades.count { it.pnlDollar > 0 } * 100.0 / oosTrades.size
        } else 0.0

        return BacktestReport(
            config = config,
            totalTrades = trades.size,
            winningTrades = wins.size,
            losingTrades = losses.size,
            winRatePct = if (trades.isNotEmpty()) wins.size * 100.0 / trades.size else 0.0,
            profitFactor = profitFactor,
            maxDrawdownPct = maxDdPct,
            recoveryFactor = recoveryFactor,
            expectedPayoff = expectedPayoff,
            netReturnPct = netReturnPct,
            finalEquity = equity,
            outOfSampleTrades = oosTrades.size,
            outOfSampleWinRatePct = oosWinRate,
            equityCurve = equityCurve,
            trades = trades
        )
    }
}
