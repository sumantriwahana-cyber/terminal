package com.example.data.firebase

import androidx.annotation.Keep
import com.google.firebase.Timestamp
import com.google.firebase.firestore.DocumentId
import com.google.firebase.firestore.FieldValue
import com.google.firebase.firestore.IgnoreExtraProperties
import com.google.firebase.firestore.ServerTimestamp

@Keep
@IgnoreExtraProperties
data class TraderProfile(
    @DocumentId val id: String = "",
    val userId: String = "",
    val displayName: String = "",
    val email: String = "",
    val role: String = "TRADER",
    val activeMode: String = "ANALYSIS",
    @ServerTimestamp val createdAt: Timestamp? = null,
    @ServerTimestamp val updatedAt: Timestamp? = null
)

@Keep
@IgnoreExtraProperties
data class RiskSettingsDoc(
    @DocumentId val id: String = "",
    val userId: String = "",
    val riskPercentage: Double = 1.0,
    val fixedLot: Double = 0.05,
    val useRiskSizing: Boolean = true,
    val maxOpenPositions: Long = 4L,
    val maxDailyLossPct: Double = 3.0,
    val maxEquityDrawdownPct: Double = 10.0,
    val maxSpreadPips: Double = 35.0,
    val maxSlippagePips: Double = 8.0,
    val maxOrderVolume: Double = 5.0,
    val defaultStopLossAtrMult: Double = 1.5,
    val defaultTakeProfitAtrMult: Double = 3.0,
    val trailingStopEnabled: Boolean = true,
    val autoTradingEnabled: Boolean = false,
    val emergencyStopActive: Boolean = false,
    @ServerTimestamp val createdAt: Timestamp? = null,
    @ServerTimestamp val updatedAt: Timestamp? = null
) {
    fun toCreateMap(uid: String): Map<String, Any> = mapOf(
        "userId" to uid,
        "riskPercentage" to riskPercentage.coerceIn(0.1, 10.0),
        "fixedLot" to fixedLot.coerceIn(0.001, 100.0),
        "useRiskSizing" to useRiskSizing,
        "maxOpenPositions" to maxOpenPositions.coerceIn(1L, 50L),
        "maxDailyLossPct" to maxDailyLossPct.coerceIn(0.5, 50.0),
        "maxEquityDrawdownPct" to maxEquityDrawdownPct.coerceIn(1.0, 80.0),
        "maxSpreadPips" to maxSpreadPips.coerceIn(0.1, 500.0),
        "maxSlippagePips" to maxSlippagePips.coerceIn(0.0, 100.0),
        "maxOrderVolume" to maxOrderVolume.coerceIn(0.01, 1000.0),
        "defaultStopLossAtrMult" to defaultStopLossAtrMult.coerceIn(0.5, 10.0),
        "defaultTakeProfitAtrMult" to defaultTakeProfitAtrMult.coerceIn(0.5, 20.0),
        "trailingStopEnabled" to trailingStopEnabled,
        "autoTradingEnabled" to autoTradingEnabled,
        "emergencyStopActive" to emergencyStopActive,
        "createdAt" to FieldValue.serverTimestamp(),
        "updatedAt" to FieldValue.serverTimestamp()
    )

    fun toUpdateMap(): Map<String, Any> = mapOf(
        "riskPercentage" to riskPercentage.coerceIn(0.1, 10.0),
        "fixedLot" to fixedLot.coerceIn(0.001, 100.0),
        "useRiskSizing" to useRiskSizing,
        "maxOpenPositions" to maxOpenPositions.coerceIn(1L, 50L),
        "maxDailyLossPct" to maxDailyLossPct.coerceIn(0.5, 50.0),
        "maxEquityDrawdownPct" to maxEquityDrawdownPct.coerceIn(1.0, 80.0),
        "maxSpreadPips" to maxSpreadPips.coerceIn(0.1, 500.0),
        "maxSlippagePips" to maxSlippagePips.coerceIn(0.0, 100.0),
        "maxOrderVolume" to maxOrderVolume.coerceIn(0.01, 1000.0),
        "defaultStopLossAtrMult" to defaultStopLossAtrMult.coerceIn(0.5, 10.0),
        "defaultTakeProfitAtrMult" to defaultTakeProfitAtrMult.coerceIn(0.5, 20.0),
        "trailingStopEnabled" to trailingStopEnabled,
        "autoTradingEnabled" to autoTradingEnabled,
        "emergencyStopActive" to emergencyStopActive,
        "updatedAt" to FieldValue.serverTimestamp()
    )
}

@Keep
@IgnoreExtraProperties
data class BrokerProfileDoc(
    @DocumentId val id: String = "",
    val userId: String = "",
    val name: String = "Quantum Demo Account",
    val providerType: String = "PAPER_DEMO",
    val gatewayUrl: String = "",
    val accountMode: String = "DEMO",
    val accountCurrency: String = "USD",
    val leverage: Long = 100L,
    val initialDemoBalance: Double = 25000.0,
    @ServerTimestamp val createdAt: Timestamp? = null,
    @ServerTimestamp val updatedAt: Timestamp? = null
) {
    fun toCreateMap(uid: String): Map<String, Any> = mapOf(
        "userId" to uid,
        "name" to name.take(60).ifBlank { "Broker Profile" },
        "providerType" to providerType,
        "gatewayUrl" to gatewayUrl.take(300),
        "accountMode" to accountMode,
        "accountCurrency" to accountCurrency.take(10).ifBlank { "USD" },
        "leverage" to leverage.coerceIn(1L, 1000L),
        "initialDemoBalance" to initialDemoBalance.coerceIn(100.0, 10000000.0),
        "createdAt" to FieldValue.serverTimestamp(),
        "updatedAt" to FieldValue.serverTimestamp()
    )

    fun toUpdateMap(): Map<String, Any> = mapOf(
        "name" to name.take(60).ifBlank { "Broker Profile" },
        "providerType" to providerType,
        "gatewayUrl" to gatewayUrl.take(300),
        "accountMode" to accountMode,
        "accountCurrency" to accountCurrency.take(10).ifBlank { "USD" },
        "leverage" to leverage.coerceIn(1L, 1000L),
        "initialDemoBalance" to initialDemoBalance.coerceIn(100.0, 10000000.0),
        "updatedAt" to FieldValue.serverTimestamp()
    )
}

@Keep
@IgnoreExtraProperties
data class TradeLogDoc(
    @DocumentId val id: String = "",
    val userId: String = "",
    val ticket: String = "",
    val symbol: String = "",
    val side: String = "BUY",
    val accountMode: String = "DEMO",
    val executionSource: String = "MANUAL",
    val volume: Double = 0.0,
    val entryPrice: Double = 0.0,
    val exitPrice: Double = 0.0,
    val stopLoss: Double = 0.0,
    val takeProfit: Double = 0.0,
    val realizedPnL: Double = 0.0,
    val commission: Double = 0.0,
    val sessionName: String = "GLOBAL",
    val closeReason: String = "MANUAL_CLOSE",
    val openedAtMs: Long = 0L,
    val closedAtMs: Long = 0L,
    @ServerTimestamp val createdAt: Timestamp? = null,
    @ServerTimestamp val updatedAt: Timestamp? = null
)

@Keep
@IgnoreExtraProperties
data class JournalEntryDoc(
    @DocumentId val id: String = "",
    val userId: String = "",
    val symbol: String = "",
    val tradeTicket: String = "",
    val setupTag: String = "",
    val marketRegime: String = "",
    val emotionRating: Long = 3L,
    val notes: String = "",
    val lessonsLearned: String = "",
    @ServerTimestamp val createdAt: Timestamp? = null,
    @ServerTimestamp val updatedAt: Timestamp? = null
)

@Keep
@IgnoreExtraProperties
data class TerminalNotificationDoc(
    @DocumentId val id: String = "",
    val userId: String = "",
    val category: String = "SIGNAL",
    val severity: String = "INFO",
    val title: String = "",
    val message: String = "",
    val symbol: String = "",
    val acknowledged: Boolean = false,
    @ServerTimestamp val createdAt: Timestamp? = null,
    @ServerTimestamp val updatedAt: Timestamp? = null
)

@Keep
@IgnoreExtraProperties
data class BacktestRunDoc(
    @DocumentId val id: String = "",
    val userId: String = "",
    val symbol: String = "",
    val timeframe: String = "",
    val strategyName: String = "",
    val totalTrades: Long = 0L,
    val winRatePct: Double = 0.0,
    val profitFactor: Double = 0.0,
    val maxDrawdownPct: Double = 0.0,
    val netReturnPct: Double = 0.0,
    val outOfSampleAccuracyPct: Double = 0.0,
    @ServerTimestamp val createdAt: Timestamp? = null,
    @ServerTimestamp val updatedAt: Timestamp? = null
)
