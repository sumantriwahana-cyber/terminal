package com.example.domain.risk

import com.example.data.firebase.RiskSettingsDoc
import com.example.domain.model.BrokerAccountInfo
import com.example.domain.model.DataFeedHealth
import com.example.domain.model.FeedConnectionState
import com.example.domain.model.MarketTick
import com.example.domain.model.OpenPosition
import com.example.domain.model.OrderRequest
import com.example.domain.model.RiskEvaluationResult
import com.example.domain.model.TradingMode
import kotlin.math.abs

/**
 * Independent Risk Management Engine.
 * Operates completely independently from AI/LLM engines and holds hard veto power
 * over manual, AI-assisted, and automated order requests.
 */
object RiskManager {

    private const val MAX_STALE_FEED_MS = 20_000L

    fun calculateRecommendedVolume(
        account: BrokerAccountInfo,
        entryPrice: Double,
        stopLossPrice: Double,
        settings: RiskSettingsDoc
    ): Double {
        if (!settings.useRiskSizing) {
            return settings.fixedLot.coerceIn(0.001, settings.maxOrderVolume)
        }
        val equity = account.equity.coerceAtLeast(0.0)
        val riskAmount = equity * (settings.riskPercentage / 100.0)
        val slDist = abs(entryPrice - stopLossPrice)
        if (equity <= 0.0 || slDist <= 0.0) {
            return settings.fixedLot.coerceIn(0.001, settings.maxOrderVolume)
        }
        val multiplier = if (entryPrice < 200.0 && entryPrice > 0.1) 10_000.0 else 1.0
        val rawVol = riskAmount / (slDist * multiplier)
        return rawVol.coerceIn(0.001, settings.maxOrderVolume)
    }

    fun evaluateOrder(
        request: OrderRequest,
        mode: TradingMode,
        account: BrokerAccountInfo,
        openPositions: List<OpenPosition>,
        tick: MarketTick?,
        feedHealth: DataFeedHealth,
        settings: RiskSettingsDoc
    ): RiskEvaluationResult {
        val warnings = mutableListOf<String>()

        if (settings.emergencyStopActive) {
            return RiskEvaluationResult(
                approved = false,
                recommendedVolume = 0.0,
                rejectedReason = "Emergency Trading Lock is ACTIVE. Clear lock before trading.",
                violatedRule = "EMERGENCY_STOP"
            )
        }

        if (mode == TradingMode.ANALYSIS) {
            return RiskEvaluationResult(
                approved = false,
                recommendedVolume = 0.0,
                rejectedReason = "Terminal is in ANALYSIS MODE. Switch to DEMO or LIVE mode to send orders.",
                violatedRule = "ANALYSIS_MODE"
            )
        }

        if (!account.connected) {
            return RiskEvaluationResult(
                approved = false,
                recommendedVolume = 0.0,
                rejectedReason = "Broker account is disconnected.",
                violatedRule = "BROKER_DISCONNECTED"
            )
        }

        if (feedHealth.state == FeedConnectionState.DISCONNECTED ||
            feedHealth.state == FeedConnectionState.ERROR ||
            tick == null
        ) {
            return RiskEvaluationResult(
                approved = false,
                recommendedVolume = 0.0,
                rejectedReason = "Live market data feed is unavailable or in error state.",
                violatedRule = "DATA_FEED_OFFLINE"
            )
        }

        val feedAge = System.currentTimeMillis() - tick.timestampMs
        if (feedAge > MAX_STALE_FEED_MS) {
            return RiskEvaluationResult(
                approved = false,
                recommendedVolume = 0.0,
                rejectedReason = "Market tick is stale (${feedAge / 1000}s old). Blocking new entries.",
                violatedRule = "STALE_MARKET_DATA"
            )
        }

        if (tick.marketStatus.contains("CLOSED", ignoreCase = true)) {
            return RiskEvaluationResult(
                approved = false,
                recommendedVolume = 0.0,
                rejectedReason = "Market is currently closed (${tick.marketStatus}).",
                violatedRule = "TRADING_SESSION_CLOSED"
            )
        }

        if (tick.spreadPips > settings.maxSpreadPips) {
            return RiskEvaluationResult(
                approved = false,
                recommendedVolume = 0.0,
                rejectedReason = "Spread ${String.format("%.2f", tick.spreadPips)} pips exceeds max limit (${settings.maxSpreadPips}).",
                violatedRule = "MAX_SPREAD_FILTER"
            )
        }

        if (openPositions.size >= settings.maxOpenPositions.toInt()) {
            return RiskEvaluationResult(
                approved = false,
                recommendedVolume = 0.0,
                rejectedReason = "Maximum open positions reached (${openPositions.size}/${settings.maxOpenPositions}).",
                violatedRule = "MAX_OPEN_POSITIONS"
            )
        }

        val maxDailyLossAmt = account.balance * (settings.maxDailyLossPct / 100.0)
        if (account.balance > 0.0 && account.dailyPnL <= -maxDailyLossAmt) {
            return RiskEvaluationResult(
                approved = false,
                recommendedVolume = 0.0,
                rejectedReason = "Daily loss limit reached (${String.format("%.2f", account.dailyPnL)} ${account.currency}).",
                violatedRule = "MAX_DAILY_LOSS"
            )
        }

        if (account.currentDrawdownPct >= settings.maxEquityDrawdownPct) {
            return RiskEvaluationResult(
                approved = false,
                recommendedVolume = 0.0,
                rejectedReason = "Equity drawdown ${String.format("%.2f", account.currentDrawdownPct)}% exceeds max ${settings.maxEquityDrawdownPct}%.",
                violatedRule = "MAX_EQUITY_DRAWDOWN"
            )
        }

        if (request.volume <= 0.0 || request.volume > settings.maxOrderVolume) {
            return RiskEvaluationResult(
                approved = false,
                recommendedVolume = settings.maxOrderVolume,
                rejectedReason = "Requested volume ${request.volume} exceeds max allowed volume (${settings.maxOrderVolume}).",
                violatedRule = "MAX_ORDER_VOLUME"
            )
        }

        val entry = request.limitOrStopPrice ?: tick.last
        val notional = if (entry < 200.0 && entry > 0.1) request.volume * 10_000.0 * entry else request.volume * entry
        val reqMargin = notional / account.leverage.coerceAtLeast(1)
        if (reqMargin > account.freeMargin) {
            return RiskEvaluationResult(
                approved = false,
                recommendedVolume = 0.0,
                rejectedReason = "Insufficient free margin (Required: ${String.format("%.2f", reqMargin)}, Free: ${String.format("%.2f", account.freeMargin)}).",
                violatedRule = "MARGIN_PROTECTION"
            )
        }

        if (request.stopLoss <= 0.0) {
            warnings.add("No Stop Loss attached — elevated capital risk.")
        }

        return RiskEvaluationResult(
            approved = true,
            recommendedVolume = request.volume,
            warnings = warnings
        )
    }
}
