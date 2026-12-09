package com.example.domain.model

enum class TradingMode(val label: String) {
    ANALYSIS("ANALYSIS"),
    DEMO("DEMO"),
    LIVE("LIVE")
}

enum class OrderSide {
    BUY, SELL
}

enum class OrderType(val label: String) {
    MARKET("Market"),
    BUY_LIMIT("Buy Limit"),
    SELL_LIMIT("Sell Limit"),
    BUY_STOP("Buy Stop"),
    SELL_STOP("Sell Stop")
}

enum class ExecutionSource {
    MANUAL, AI_ASSISTED, AUTO
}

data class BrokerAccountInfo(
    val connected: Boolean = false,
    val providerName: String = "Disconnected",
    val accountLogin: String = "—",
    val accountMode: TradingMode = TradingMode.ANALYSIS,
    val currency: String = "USD",
    val balance: Double = 0.0,
    val equity: Double = 0.0,
    val freeMargin: Double = 0.0,
    val usedMargin: Double = 0.0,
    val marginLevelPct: Double = 0.0,
    val leverage: Int = 100,
    val floatingPnL: Double = 0.0,
    val dailyPnL: Double = 0.0,
    val totalRealizedPnL: Double = 0.0,
    val peakEquity: Double = 0.0,
    val currentDrawdownPct: Double = 0.0,
    val lastSyncMs: Long = 0L
)

data class OpenPosition(
    val ticket: String,
    val symbol: String,
    val side: OrderSide,
    val volume: Double,
    val entryPrice: Double,
    val currentPrice: Double,
    val stopLoss: Double,
    val takeProfit: Double,
    val trailingStopDistance: Double = 0.0,
    val floatingPnL: Double = 0.0,
    val commission: Double = 0.0,
    val openedAtMs: Long,
    val accountMode: TradingMode,
    val executionSource: ExecutionSource
)

data class PendingOrder(
    val orderId: String,
    val symbol: String,
    val orderType: OrderType,
    val side: OrderSide,
    val volume: Double,
    val triggerPrice: Double,
    val stopLoss: Double,
    val takeProfit: Double,
    val createdAtMs: Long,
    val accountMode: TradingMode
)

data class OrderRequest(
    val symbol: MarketSymbol,
    val side: OrderSide,
    val orderType: OrderType = OrderType.MARKET,
    val volume: Double,
    val limitOrStopPrice: Double? = null,
    val stopLoss: Double = 0.0,
    val takeProfit: Double = 0.0,
    val trailingStopDistance: Double = 0.0,
    val executionSource: ExecutionSource = ExecutionSource.MANUAL,
    val clientOrderId: String = "QNT-${System.currentTimeMillis()}"
)

sealed interface OrderExecutionResult {
    data class Confirmed(
        val ticket: String,
        val fillPrice: Double,
        val message: String
    ) : OrderExecutionResult

    data class Rejected(
        val reason: String,
        val code: String = "BROKER_REJECTED"
    ) : OrderExecutionResult
}

data class RiskEvaluationResult(
    val approved: Boolean,
    val recommendedVolume: Double,
    val rejectedReason: String? = null,
    val violatedRule: String? = null,
    val warnings: List<String> = emptyList()
)

data class RiskAuditEvent(
    val id: String,
    val timestampMs: Long,
    val symbol: String,
    val ruleName: String,
    val reason: String,
    val blocked: Boolean
)
