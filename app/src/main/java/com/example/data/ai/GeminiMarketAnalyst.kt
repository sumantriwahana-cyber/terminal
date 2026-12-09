package com.example.data.ai

import android.util.Log
import com.example.domain.model.MarketTick
import com.example.domain.quant.EmaSlopeAtrAnalysis
import com.example.domain.quant.MultiTimeframeSummary
import com.example.domain.quant.QuantumSignal
import com.google.firebase.Firebase
import com.google.firebase.ai.GenerativeModel
import com.google.firebase.ai.ai
import com.google.firebase.ai.type.QuotaExceededException
import com.google.firebase.ai.type.RequestTimeoutException
import com.google.firebase.ai.type.Schema
import com.google.firebase.ai.type.ServerException
import com.google.firebase.ai.type.ThinkingLevel
import com.google.firebase.ai.type.content
import com.google.firebase.ai.type.generationConfig
import com.google.firebase.ai.type.thinkingConfig
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.TimeoutCancellationException
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.withTimeout
import org.json.JSONObject

data class GeminiCommentary(
    val marketConditionSummary: String,
    val signalRationale: String,
    val riskFactors: List<String>,
    val actionableWatchlistNote: String,
    val modelUsed: String,
    val generatedAtMs: Long
)

/**
 * LLM Analysis Engine powered by Firebase AI Logic (Gemini).
 * Strictly advisory: explains live quantitative signals, market regime, and risks.
 * Never executes trades or overrides Risk Management.
 */
class GeminiMarketAnalyst {

    private val commentarySchema = Schema.obj(
        properties = mapOf(
            "marketConditionSummary" to Schema.string(
                description = "Concise 2-sentence institutional summary of current market structure and liquidity."
            ),
            "signalRationale" to Schema.string(
                description = "Why the fused Rule+ML engine is indicating BUY, SELL, or WAIT based on EMA Slope, ATR, RSI, ADX, and MTF."
            ),
            "riskFactors" to Schema.array(
                items = Schema.string(),
                description = "2 to 3 key risk factors (spread, volatility, timeframe conflicts, drawdown)."
            ),
            "actionableWatchlistNote" to Schema.string(
                description = "Specific key price levels or confirmation triggers to monitor next."
            )
        )
    )

    private val systemText = content {
        text(
            "You are an institutional quantitative trading analyst inside the QUANTUM AI LIVE TRADING TERMINAL. " +
                "Analyze ONLY the real-time market metrics, EMA Slope + ATR readings, Walk-Forward ML probabilities, " +
                "and Multi-Timeframe alignments provided. Never invent prices or claim guaranteed profits. " +
                "Remind traders that risk management rules govern all execution."
        )
    }

    private fun buildConfig(level: ThinkingLevel) = generationConfig {
        responseMimeType = "application/json"
        responseSchema = commentarySchema
        maxOutputTokens = 4096
        thinkingConfig = thinkingConfig {
            thinkingLevel = level
        }
    }

    private val primaryModel: GenerativeModel by lazy {
        Firebase.ai.generativeModel(
            modelName = "gemini-4-hydrogen",
            generationConfig = buildConfig(ThinkingLevel.LOW),
            systemInstruction = systemText
        )
    }

    private val fallbackModel: GenerativeModel by lazy {
        Firebase.ai.generativeModel(
            modelName = "gemini-3.5-flash-lite",
            generationConfig = buildConfig(ThinkingLevel.MINIMAL),
            systemInstruction = systemText
        )
    }

    suspend fun analyzeMarket(
        tick: MarketTick,
        signal: QuantumSignal,
        emaSlope: EmaSlopeAtrAnalysis,
        mtf: MultiTimeframeSummary?
    ): Result<GeminiCommentary> {
        val mtfText = mtf?.rows?.joinToString("; ") {
            "${it.timeframe.label}:${it.bias}(RSI=${String.format("%.1f", it.rsi)})"
        } ?: "Single timeframe"

        val prompt = """
            Symbol: ${tick.symbol} (${tick.providerName}, Session: ${tick.marketSession})
            Live Bid/Ask/Last: ${tick.bid} / ${tick.ask} / ${tick.last} (Spread: ${String.format("%.2f", tick.spreadPips)} pips)
            24h Change: ${String.format("%.2f", tick.changePct24h)}%
            Timeframe: ${signal.timeframe.label}
            Fused Signal: ${signal.action.name} (Calibrated Confidence: ${String.format("%.1f", signal.confidencePct)}%, Bullish Prob: ${String.format("%.1f", signal.bullishProbPct)}%)
            ML Walk-Forward OOS Accuracy: ${String.format("%.1f", signal.outOfSampleAccuracyPct)}%
            Market Regime: ${signal.regime.name} | Volatility: ${signal.volatilityLevel}
            EMA Slope + ATR: Direction=${emaSlope.slopeDirection.name}, Strength=${String.format("%.1f", emaSlope.slopeStrength)}, NormalizedATR=${String.format("%.3f", emaSlope.atrNormalized)}%, Trend=${emaSlope.trendClassification.name}, Reversal=${emaSlope.slopeReversal}
            Indicators: RSI=${String.format("%.1f", signal.rsiValue)}, ADX=${String.format("%.1f", signal.adxValue)}, ATR=${String.format("%.4f", signal.atrValue)}, MACD_Hist=${String.format("%.4f", signal.macdHist)}
            Proposed Levels: Entry=${signal.entryPrice}, SL=${signal.stopLoss}, TP=${signal.takeProfit}, R:R=${String.format("%.2f", signal.riskRewardRatio)}
            Multi-Timeframe Matrix: $mtfText
            Conflict Warning: ${mtf?.conflictWarning ?: "None"}
        """.trimIndent()

        return try {
            val (jsonStr, modelName) = executeWithFallback(prompt)
            if (jsonStr.isBlank()) {
                return Result.failure(IllegalStateException("Gemini returned an empty commentary response."))
            }
            val obj = JSONObject(jsonStr)
            val risksArr = obj.optJSONArray("riskFactors")
            val risks = mutableListOf<String>()
            if (risksArr != null) {
                for (i in 0 until risksArr.length()) {
                    risks.add(risksArr.getString(i))
                }
            }
            Result.success(
                GeminiCommentary(
                    marketConditionSummary = obj.getString("marketConditionSummary"),
                    signalRationale = obj.getString("signalRationale"),
                    riskFactors = risks,
                    actionableWatchlistNote = obj.getString("actionableWatchlistNote"),
                    modelUsed = modelName,
                    generatedAtMs = System.currentTimeMillis()
                )
            )
        } catch (e: TimeoutCancellationException) {
            Log.e(TAG, "Gemini analysis timed out after fallback", e)
            Result.failure(IllegalStateException("AI analysis timed out. Please retry."))
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            Log.e(TAG, "Gemini analysis failed", e)
            Result.failure(e)
        }
    }

    private suspend fun executeWithFallback(prompt: String): Pair<String, String> {
        try {
            val res = withTimeout(PRIMARY_TIMEOUT_MS) {
                val buf = StringBuilder()
                primaryModel.generateContentStream(prompt).collect { chunk ->
                    buf.append(chunk.text.orEmpty())
                }
                buf.toString()
            }
            return res to "gemini-4-hydrogen"
        } catch (e: TimeoutCancellationException) {
            currentCoroutineContext().ensureActive()
            Log.w(TAG, "Primary model timed out; failing over to gemini-3.5-flash-lite", e)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            if (!isTransientAiFailure(e)) throw e
            Log.w(TAG, "Primary model transient failure; failing over to gemini-3.5-flash-lite", e)
        }

        val fallbackRes = withTimeout(FALLBACK_TIMEOUT_MS) {
            val buf = StringBuilder()
            fallbackModel.generateContentStream(prompt).collect { chunk ->
                buf.append(chunk.text.orEmpty())
            }
            buf.toString()
        }
        return fallbackRes to "gemini-3.5-flash-lite"
    }

    private fun isTransientAiFailure(e: Exception): Boolean {
        if (e is RequestTimeoutException || e is QuotaExceededException) return true
        if (e is ServerException) {
            val msg = e.message.orEmpty().lowercase()
            if ("app check" in msg || NON_TRANSIENT_HTTP_REGEX.containsMatchIn(msg)) return false
            return TRANSIENT_HTTP_REGEX.containsMatchIn(msg) ||
                TRANSIENT_PHRASES.any { it in msg }
        }
        return false
    }

    companion object {
        private const val TAG = "GeminiMarketAnalyst"
        private const val PRIMARY_TIMEOUT_MS = 25_000L
        private const val FALLBACK_TIMEOUT_MS = 35_000L
        private val TRANSIENT_HTTP_REGEX = Regex("\\b(?:429|503|504)\\b")
        private val NON_TRANSIENT_HTTP_REGEX = Regex("\\b(?:400|401|403)\\b")
        private val TRANSIENT_PHRASES = listOf(
            "unavailable", "overloaded", "high demand",
            "resource exhausted", "resource_exhausted", "quota",
            "rate limit", "too many requests", "deadline exceeded"
        )
    }
}
