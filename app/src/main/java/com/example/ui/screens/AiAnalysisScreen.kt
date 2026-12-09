package com.example.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.AutoAwesome
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.filled.Warning
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.example.domain.model.MarketSymbol
import com.example.domain.quant.IndicatorBundle
import com.example.domain.quant.MultiTimeframeSummary
import com.example.domain.quant.QuantumSignal
import com.example.domain.quant.SignalAction
import com.example.ui.AiUiState
import com.example.ui.components.MetricTile
import com.example.ui.components.QuantumGlassCard
import com.example.ui.components.QuantumStatusPill
import com.example.ui.components.formatPrice
import com.example.ui.theme.QuantumAmber
import com.example.ui.theme.QuantumAmberBg
import com.example.ui.theme.QuantumBearish
import com.example.ui.theme.QuantumBearishBg
import com.example.ui.theme.QuantumBullish
import com.example.ui.theme.QuantumBullishBg
import com.example.ui.theme.QuantumCyan
import com.example.ui.theme.QuantumObsidian
import com.example.ui.theme.QuantumSurfaceElevated
import com.example.ui.theme.QuantumTextMuted
import com.example.ui.theme.QuantumTextSecondary
import java.util.Locale

@Composable
fun AiAnalysisScreen(
    symbol: MarketSymbol,
    signal: QuantumSignal?,
    indicators: IndicatorBundle?,
    mtfSummary: MultiTimeframeSummary?,
    mtfLoading: Boolean,
    aiState: AiUiState,
    onRefreshMtf: () -> Unit,
    onRequestGeminiAnalysis: () -> Unit
) {
    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(12.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        // 1. Signal Fusion Hero Card
        val sigColor = when (signal?.action) {
            SignalAction.BUY -> QuantumBullish
            SignalAction.SELL -> QuantumBearish
            else -> QuantumAmber
        }
        val sigBg = when (signal?.action) {
            SignalAction.BUY -> QuantumBullishBg
            SignalAction.SELL -> QuantumBearishBg
            else -> QuantumAmberBg
        }

        QuantumGlassCard(borderColor = sigColor) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Column {
                    Text(
                        text = "HYBRID SIGNAL FUSION • ${symbol.symbol}",
                        style = MaterialTheme.typography.labelSmall,
                        color = QuantumTextSecondary
                    )
                    Spacer(Modifier.height(4.dp))
                    Text(
                        text = signal?.action?.name ?: "CALIBRATING",
                        style = MaterialTheme.typography.displayLarge,
                        color = sigColor,
                        fontWeight = FontWeight.Bold
                    )
                }
                QuantumStatusPill(
                    text = signal?.regime?.name?.replace("_", " ") ?: "SYNCING",
                    color = sigColor,
                    backgroundColor = sigBg
                )
            }

            Spacer(Modifier.height(10.dp))
            if (signal != null) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    MetricTile(
                        label = "CONFIDENCE",
                        value = String.format(Locale.US, "%.1f%%", signal.confidencePct),
                        valueColor = QuantumCyan,
                        modifier = Modifier.weight(1f)
                    )
                    MetricTile(
                        label = "ML OOS ACC",
                        value = String.format(Locale.US, "%.1f%%", signal.outOfSampleAccuracyPct),
                        valueColor = QuantumBullish,
                        modifier = Modifier.weight(1f)
                    )
                    MetricTile(
                        label = "R:R RATIO",
                        value = String.format(Locale.US, "1 : %.2f", signal.riskRewardRatio),
                        modifier = Modifier.weight(1f)
                    )
                }

                Spacer(Modifier.height(10.dp))
                // Bullish vs Bearish Probability Gauge
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween
                ) {
                    Text(
                        text = "Bullish ${String.format(Locale.US, "%.1f%%", signal.bullishProbPct)}",
                        style = MaterialTheme.typography.labelSmall,
                        color = QuantumBullish
                    )
                    Text(
                        text = "Bearish ${String.format(Locale.US, "%.1f%%", signal.bearishProbPct)}",
                        style = MaterialTheme.typography.labelSmall,
                        color = QuantumBearish
                    )
                }
                Spacer(Modifier.height(4.dp))
                LinearProgressIndicator(
                    progress = { (signal.bullishProbPct / 100.0).toFloat().coerceIn(0f, 1f) },
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(8.dp)
                        .clip(RoundedCornerShape(4.dp)),
                    color = QuantumBullish,
                    trackColor = QuantumBearish
                )

                Spacer(Modifier.height(10.dp))
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    MetricTile(
                        label = "ENTRY",
                        value = formatPrice(signal.entryPrice, symbol.priceDecimals),
                        modifier = Modifier.weight(1f)
                    )
                    MetricTile(
                        label = "STOP LOSS",
                        value = formatPrice(signal.stopLoss, symbol.priceDecimals),
                        valueColor = QuantumBearish,
                        modifier = Modifier.weight(1f)
                    )
                    MetricTile(
                        label = "TAKE PROFIT",
                        value = formatPrice(signal.takeProfit, symbol.priceDecimals),
                        valueColor = QuantumBullish,
                        modifier = Modifier.weight(1f)
                    )
                }

                Spacer(Modifier.height(8.dp))
                signal.reasons.forEach { r ->
                    Text(
                        text = "• $r",
                        style = MaterialTheme.typography.bodyMedium,
                        color = QuantumTextSecondary
                    )
                }
            }
        }

        // 2. Specialized EMA Slope + ATR Analysis Card
        val slopeAtr = indicators?.emaSlopeAtr
        QuantumGlassCard {
            Text(
                text = "EMA SLOPE + ATR DIAGNOSTICS",
                style = MaterialTheme.typography.titleMedium,
                color = QuantumCyan
            )
            Spacer(Modifier.height(8.dp))
            if (slopeAtr != null) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    MetricTile(
                        label = "DIRECTION",
                        value = slopeAtr.slopeDirection.name,
                        valueColor = when (slopeAtr.slopeDirection.name) {
                            "UP" -> QuantumBullish
                            "DOWN" -> QuantumBearish
                            else -> QuantumAmber
                        },
                        modifier = Modifier.weight(1f)
                    )
                    MetricTile(
                        label = "STRENGTH",
                        value = String.format(Locale.US, "%.1f", slopeAtr.slopeStrength),
                        modifier = Modifier.weight(1f)
                    )
                    MetricTile(
                        label = "ATR NORM%",
                        value = String.format(Locale.US, "%.3f%%", slopeAtr.atrNormalized),
                        modifier = Modifier.weight(1f)
                    )
                }
                Spacer(Modifier.height(8.dp))
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    MetricTile(
                        label = "TREND CLASS",
                        value = slopeAtr.trendClassification.name,
                        modifier = Modifier.weight(1f)
                    )
                    MetricTile(
                        label = "ACCELERATION",
                        value = String.format(Locale.US, "%+.3f", slopeAtr.slopeAcceleration),
                        modifier = Modifier.weight(1f)
                    )
                    MetricTile(
                        label = "REVERSAL",
                        value = slopeAtr.slopeReversal,
                        modifier = Modifier.weight(1f)
                    )
                }
            } else {
                Text("Calculating EMA Slope + ATR...", color = QuantumTextMuted)
            }
        }

        // 3. Multi-Timeframe Analysis Matrix
        QuantumGlassCard {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Column {
                    Text(
                        text = "MULTI-TIMEFRAME MATRIX",
                        style = MaterialTheme.typography.titleMedium,
                        color = MaterialTheme.colorScheme.onSurface
                    )
                    Text(
                        text = "M1 Entry -> D1 Long-Term Alignment",
                        style = MaterialTheme.typography.labelSmall,
                        color = QuantumTextMuted
                    )
                }
                IconButton(
                    onClick = onRefreshMtf,
                    modifier = Modifier.size(48.dp).testTag("refresh_mtf_button")
                ) {
                    if (mtfLoading) {
                        CircularProgressIndicator(modifier = Modifier.size(18.dp), strokeWidth = 2.dp)
                    } else {
                        Icon(Icons.Default.Refresh, contentDescription = "Refresh MTF", tint = QuantumCyan)
                    }
                }
            }

            if (mtfSummary?.hasConflict == true && mtfSummary.conflictWarning != null) {
                Spacer(Modifier.height(6.dp))
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(8.dp))
                        .background(QuantumAmberBg)
                        .border(1.dp, QuantumAmber, RoundedCornerShape(8.dp))
                        .padding(8.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Icon(Icons.Default.Warning, contentDescription = null, tint = QuantumAmber, modifier = Modifier.size(18.dp))
                    Spacer(Modifier.width(6.dp))
                    Text(
                        text = mtfSummary.conflictWarning,
                        style = MaterialTheme.typography.labelSmall,
                        color = QuantumAmber
                    )
                }
            }

            Spacer(Modifier.height(8.dp))
            mtfSummary?.rows?.forEach { row ->
                val biasCol = when (row.bias) {
                    "BULLISH" -> QuantumBullish
                    "BEARISH" -> QuantumBearish
                    else -> QuantumAmber
                }
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(vertical = 4.dp)
                        .clip(RoundedCornerShape(8.dp))
                        .background(QuantumSurfaceElevated)
                        .padding(horizontal = 10.dp, vertical = 8.dp),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Column(modifier = Modifier.weight(1.3f)) {
                        Text(row.timeframe.label, style = MaterialTheme.typography.labelLarge, color = QuantumCyan)
                        Text(row.timeframe.roleDescription, style = MaterialTheme.typography.labelSmall, color = QuantumTextMuted)
                    }
                    Text(
                        text = row.bias,
                        style = MaterialTheme.typography.labelMedium,
                        color = biasCol,
                        fontWeight = FontWeight.Bold,
                        modifier = Modifier.weight(1f)
                    )
                    Text(
                        text = "Str ${String.format(Locale.US, "%.0f", row.trendStrength)} | RSI ${String.format(Locale.US, "%.0f", row.rsi)}",
                        style = MaterialTheme.typography.labelSmall,
                        color = QuantumTextSecondary
                    )
                }
            }
        }

        // 4. Gemini LLM Market Commentary (Firebase AI Logic)
        QuantumGlassCard(borderColor = QuantumCyan) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Icon(Icons.Default.AutoAwesome, contentDescription = null, tint = QuantumCyan)
                    Spacer(Modifier.width(6.dp))
                    Text(
                        text = "GEMINI AI MARKET ANALYST",
                        style = MaterialTheme.typography.titleMedium,
                        color = QuantumCyan
                    )
                }
                Button(
                    onClick = onRequestGeminiAnalysis,
                    colors = ButtonDefaults.buttonColors(
                        containerColor = QuantumCyan,
                        contentColor = QuantumObsidian
                    ),
                    modifier = Modifier.testTag("run_gemini_analysis_button")
                ) {
                    Text("Analyze", style = MaterialTheme.typography.labelMedium, fontWeight = FontWeight.Bold)
                }
            }

            Spacer(Modifier.height(10.dp))
            when (aiState) {
                AiUiState.Idle -> {
                    Text(
                        text = "Tap Analyze to generate institutional Gemini commentary from live market feeds, EMA Slope + ATR metrics, and Walk-Forward ML outputs. Advisory only — Risk Management controls all execution.",
                        style = MaterialTheme.typography.bodyMedium,
                        color = QuantumTextSecondary
                    )
                }
                AiUiState.Loading -> {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        CircularProgressIndicator(modifier = Modifier.size(20.dp), color = QuantumCyan, strokeWidth = 2.dp)
                        Spacer(Modifier.width(10.dp))
                        Text("Streaming Gemini market synthesis...", color = QuantumCyan)
                    }
                }
                is AiUiState.Error -> {
                    Text(
                        text = "AI Error: ${aiState.message}",
                        style = MaterialTheme.typography.bodyMedium,
                        color = QuantumBearish
                    )
                }
                is AiUiState.Success -> {
                    val c = aiState.commentary
                    Text("Market Condition", style = MaterialTheme.typography.labelMedium, color = QuantumCyan)
                    Text(c.marketConditionSummary, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurface)
                    Spacer(Modifier.height(8.dp))
                    Text("Signal Rationale", style = MaterialTheme.typography.labelMedium, color = QuantumCyan)
                    Text(c.signalRationale, style = MaterialTheme.typography.bodyMedium, color = QuantumTextSecondary)
                    Spacer(Modifier.height(8.dp))
                    Text("Key Risk Factors", style = MaterialTheme.typography.labelMedium, color = QuantumAmber)
                    c.riskFactors.forEach { rf ->
                        Text("• $rf", style = MaterialTheme.typography.bodyMedium, color = QuantumTextSecondary)
                    }
                    Spacer(Modifier.height(8.dp))
                    Text("Watchlist Trigger", style = MaterialTheme.typography.labelMedium, color = QuantumBullish)
                    Text(c.actionableWatchlistNote, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurface)
                    Spacer(Modifier.height(4.dp))
                    Text(
                        text = "Model: ${c.modelUsed} • Advisory Only",
                        style = MaterialTheme.typography.labelSmall,
                        color = QuantumTextMuted
                    )
                }
            }
        }
    }
}
