package com.example

import com.example.data.firebase.RiskSettingsDoc
import com.example.domain.backtest.BacktestConfig
import com.example.domain.backtest.BacktestEngine
import com.example.domain.backtest.BacktestStrategy
import com.example.domain.model.AssetClass
import com.example.domain.model.BrokerAccountInfo
import com.example.domain.model.Candle
import com.example.domain.model.DataFeedHealth
import com.example.domain.model.ExecutionSource
import com.example.domain.model.FeedConnectionState
import com.example.domain.model.MarketSymbol
import com.example.domain.model.MarketTick
import com.example.domain.model.OpenPosition
import com.example.domain.model.OrderRequest
import com.example.domain.model.OrderSide
import com.example.domain.model.OrderType
import com.example.domain.model.Timeframe
import com.example.domain.model.TradingMode
import com.example.domain.quant.HybridAiEngine
import com.example.domain.quant.MultiTimeframeRow
import com.example.domain.quant.SignalAction
import com.example.domain.quant.SlopeDirection
import com.example.domain.quant.TechnicalIndicators
import com.example.domain.quant.TrendClassification
import com.example.domain.risk.RiskManager
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test

class QuantumEngineUnitTest {

    private fun buildTrendCandles(count: Int, step: Double, startPrice: Double = 100.0): List<Candle> {
        val baseTime = 1_700_000_000_000L
        return (0 until count).map { i ->
            val open = startPrice + i * step
            val close = open + step * 0.85
            val high = maxOf(open, close) + kotlin.math.abs(step) * 0.4 + 0.15
            val low = minOf(open, close) - kotlin.math.abs(step) * 0.4 - 0.15
            Candle(
                openTimeMs = baseTime + i * 60_000L,
                open = open,
                high = high,
                low = low,
                close = close,
                volume = 1000.0 + i * 10.0,
                closed = true
            )
        }
    }

    @Test
    fun emaSlopeAtr_detectsUptrendAndDowntrendAccurately() {
        val bullCandles = buildTrendCandles(80, step = 1.2, startPrice = 100.0)
        val bullAnalysis = TechnicalIndicators.analyzeEmaSlopeAtr(bullCandles)
        assertEquals(SlopeDirection.UP, bullAnalysis.slopeDirection)
        assertTrue(
            bullAnalysis.trendClassification == TrendClassification.UP ||
                bullAnalysis.trendClassification == TrendClassification.STRONG_UP
        )
        assertTrue(bullAnalysis.trendMomentum > 0.0)

        val bearCandles = buildTrendCandles(80, step = -1.2, startPrice = 300.0)
        val bearAnalysis = TechnicalIndicators.analyzeEmaSlopeAtr(bearCandles)
        assertEquals(SlopeDirection.DOWN, bearAnalysis.slopeDirection)
        assertTrue(
            bearAnalysis.trendClassification == TrendClassification.DOWN ||
                bearAnalysis.trendClassification == TrendClassification.STRONG_DOWN
        )
        assertTrue(bearAnalysis.trendMomentum < 0.0)
    }

    @Test
    fun hybridAiEngine_mtfConflictDetectionAndSignalFusion() {
        val mtfRows = listOf(
            MultiTimeframeRow(Timeframe.M1, "BULLISH", 65.0, 0.25, 60.0),
            MultiTimeframeRow(Timeframe.M5, "BULLISH", 70.0, 0.22, 62.0),
            MultiTimeframeRow(Timeframe.H1, "BEARISH", 80.0, -0.30, 38.0),
            MultiTimeframeRow(Timeframe.H4, "BEARISH", 85.0, -0.35, 35.0)
        )
        val summary = HybridAiEngine.summarizeMultiTimeframe(mtfRows)
        assertTrue(summary.hasConflict)
        assertNotNull(summary.conflictWarning)

        val bullCandles = buildTrendCandles(90, step = 1.0, startPrice = 500.0)
        val bundle = TechnicalIndicators.computeAll(bullCandles)
        val alignedMtf = HybridAiEngine.summarizeMultiTimeframe(
            listOf(
                MultiTimeframeRow(Timeframe.M15, "BULLISH", 72.0, 0.28, 62.0),
                MultiTimeframeRow(Timeframe.H1, "BULLISH", 78.0, 0.30, 64.0),
                MultiTimeframeRow(Timeframe.H4, "BULLISH", 82.0, 0.34, 65.0)
            )
        )
        val signal = HybridAiEngine.generateFusedSignal(
            symbol = "BTCUSDT",
            timeframe = Timeframe.M15,
            candles = bullCandles,
            bundle = bundle,
            mtfSummary = alignedMtf
        )
        assertEquals(SignalAction.BUY, signal.action)
        assertTrue(signal.bullishProbPct > 50.0)
        assertTrue(signal.outOfSampleAccuracyPct in 0.0..100.0)
        assertTrue(signal.takeProfit > signal.entryPrice)
        assertTrue(signal.stopLoss < signal.entryPrice)
    }

    @Test
    fun riskManager_enforcesHardVetoesAndApprovesValidOrders() {
        val now = System.currentTimeMillis()
        val btcSymbol = MarketSymbol.DEFAULT_SYMBOLS.first()
        val healthyTick = MarketTick(
            symbol = "BTCUSDT",
            bid = 64000.0,
            ask = 64005.0,
            last = 64002.5,
            spread = 5.0,
            spreadPips = 5.0,
            high24h = 65000.0,
            low24h = 63000.0,
            changePct24h = 1.2,
            tickVolume = 120.0,
            realVolume = 12000.0,
            timestampMs = now,
            latencyMs = 42L,
            providerName = "Binance WS",
            marketSession = "GLOBAL",
            marketStatus = "OPEN 24/7",
            tradingHours = "24/7"
        )
        val healthyFeed = DataFeedHealth(
            state = FeedConnectionState.CONNECTED,
            activeProvider = "Binance WS",
            latencyMs = 42L,
            lastUpdateMs = now
        )
        val healthyAccount = BrokerAccountInfo(
            connected = true,
            providerName = "Paper Demo",
            accountLogin = "DEMO-1",
            accountMode = TradingMode.DEMO,
            currency = "USD",
            balance = 25_000.0,
            equity = 25_000.0,
            freeMargin = 24_000.0,
            usedMargin = 1_000.0,
            marginLevelPct = 2500.0,
            leverage = 100,
            dailyPnL = 0.0,
            currentDrawdownPct = 0.0
        )
        val settings = RiskSettingsDoc(
            riskPercentage = 1.0,
            maxOpenPositions = 3L,
            maxDailyLossPct = 3.0,
            maxEquityDrawdownPct = 10.0,
            maxSpreadPips = 25.0,
            maxOrderVolume = 5.0,
            emergencyStopActive = false
        )
        val validOrder = OrderRequest(
            symbol = btcSymbol,
            side = OrderSide.BUY,
            orderType = OrderType.MARKET,
            volume = 0.1,
            stopLoss = 63500.0,
            takeProfit = 65000.0,
            executionSource = ExecutionSource.MANUAL
        )

        // 1. Valid order in DEMO mode -> approved
        val approved = RiskManager.evaluateOrder(
            validOrder, TradingMode.DEMO, healthyAccount, emptyList(), healthyTick, healthyFeed, settings
        )
        assertTrue(approved.approved)

        // 2. Analysis mode veto
        val analysisBlocked = RiskManager.evaluateOrder(
            validOrder, TradingMode.ANALYSIS, healthyAccount, emptyList(), healthyTick, healthyFeed, settings
        )
        assertFalse(analysisBlocked.approved)
        assertEquals("ANALYSIS_MODE", analysisBlocked.violatedRule)

        // 3. Emergency stop veto
        val eStopBlocked = RiskManager.evaluateOrder(
            validOrder, TradingMode.DEMO, healthyAccount, emptyList(), healthyTick, healthyFeed,
            settings.copy(emergencyStopActive = true)
        )
        assertFalse(eStopBlocked.approved)
        assertEquals("EMERGENCY_STOP", eStopBlocked.violatedRule)

        // 4. High spread veto
        val wideSpreadBlocked = RiskManager.evaluateOrder(
            validOrder, TradingMode.DEMO, healthyAccount, emptyList(),
            healthyTick.copy(spreadPips = 60.0), healthyFeed, settings
        )
        assertFalse(wideSpreadBlocked.approved)
        assertEquals("MAX_SPREAD_FILTER", wideSpreadBlocked.violatedRule)

        // 5. Stale tick veto
        val staleBlocked = RiskManager.evaluateOrder(
            validOrder, TradingMode.DEMO, healthyAccount, emptyList(),
            healthyTick.copy(timestampMs = now - 60_000L), healthyFeed, settings
        )
        assertFalse(staleBlocked.approved)
        assertEquals("STALE_MARKET_DATA", staleBlocked.violatedRule)

        // 6. Max drawdown veto
        val ddBlocked = RiskManager.evaluateOrder(
            validOrder, TradingMode.DEMO,
            healthyAccount.copy(currentDrawdownPct = 12.5),
            emptyList(), healthyTick, healthyFeed, settings
        )
        assertFalse(ddBlocked.approved)
        assertEquals("MAX_EQUITY_DRAWDOWN", ddBlocked.violatedRule)

        // 7. Max open positions veto
        val pos = OpenPosition(
            ticket = "T1", symbol = "BTCUSDT", side = OrderSide.BUY, volume = 0.1,
            entryPrice = 64000.0, currentPrice = 64010.0, stopLoss = 63500.0, takeProfit = 65000.0,
            floatingPnL = 1.0, commission = 0.0, trailingStopDistance = 0.0,
            openedAtMs = now, accountMode = TradingMode.DEMO, executionSource = ExecutionSource.MANUAL
        )
        val maxPosBlocked = RiskManager.evaluateOrder(
            validOrder, TradingMode.DEMO, healthyAccount, listOf(pos, pos, pos), healthyTick, healthyFeed, settings
        )
        assertFalse(maxPosBlocked.approved)
        assertEquals("MAX_OPEN_POSITIONS", maxPosBlocked.violatedRule)
    }

    @Test
    fun backtestEngine_runsWalkForwardSimulationWithDisclaimer() {
        val baseTime = 1_700_000_000_000L
        val candles = (0 until 120).map { i ->
            val wave = kotlin.math.sin(i / 6.0) * 8.0
            val close = 100.0 + i * 0.4 + wave
            val open = close - 0.5
            Candle(
                openTimeMs = baseTime + i * 300_000L,
                open = open,
                high = maxOf(open, close) + 2.5,
                low = minOf(open, close) - 2.5,
                close = close,
                volume = 1500.0,
                closed = true
            )
        }
        val report = BacktestEngine.run(
            candles,
            BacktestConfig(
                symbol = "BTCUSDT",
                timeframe = Timeframe.M5,
                strategy = BacktestStrategy.EMA_SLOPE_ATR,
                initialCapital = 10_000.0
            )
        )
        assertTrue(report.disclaimer.contains("HISTORICAL"))
        assertTrue(report.equityCurve.isNotEmpty())
        assertTrue(report.totalTrades >= 1)
    }

    @Test
    fun xauUsdPair_configuredAndEvaluatedByRiskManager() {
        val xau = MarketSymbol.DEFAULT_SYMBOLS.find { it.symbol == "XAUUSD" }
        assertNotNull(xau)
        assertEquals(AssetClass.METALS, xau!!.assetClass)
        assertEquals(0.01, xau.pipSize, 1e-6)
        assertEquals(2, xau.priceDecimals)

        val now = System.currentTimeMillis()
        val xauTick = MarketTick(
            symbol = "XAUUSD",
            bid = 2652.10,
            ask = 2652.40,
            last = 2652.25,
            spread = 0.30,
            spreadPips = 30.0,
            high24h = 2665.0,
            low24h = 2630.0,
            changePct24h = 0.45,
            tickVolume = 45.0,
            realVolume = 450.0,
            timestampMs = now,
            latencyMs = 25L,
            providerName = "Binance WS (PAXG Gold)",
            marketSession = "NEW YORK",
            marketStatus = "OPEN (PAXG Proxy)",
            tradingHours = "Sun 22:00 - Fri 22:00 UTC"
        )
        val feed = DataFeedHealth(state = FeedConnectionState.CONNECTED, activeProvider = "Binance WS (PAXG Gold)", lastUpdateMs = now)
        val acct = BrokerAccountInfo(
            connected = true, accountMode = TradingMode.DEMO, balance = 25_000.0,
            equity = 25_000.0, freeMargin = 24_000.0, leverage = 100
        )
        val settings = RiskSettingsDoc(maxSpreadPips = 50.0, maxOrderVolume = 5.0)
        val req = OrderRequest(symbol = xau, side = OrderSide.BUY, volume = 0.5, stopLoss = 2635.0, takeProfit = 2685.0)

        val res = RiskManager.evaluateOrder(req, TradingMode.DEMO, acct, emptyList(), xauTick, feed, settings)
        assertTrue(res.approved)
    }
}
