package com.example.ui.screens

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.FilterChip
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Tab
import androidx.compose.material3.TabRow
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import com.example.data.firebase.BacktestRunDoc
import com.example.data.firebase.TradeLogDoc
import com.example.domain.backtest.BacktestReport
import com.example.domain.backtest.BacktestStrategy
import com.example.domain.model.MarketSymbol
import com.example.domain.model.Timeframe
import com.example.ui.PortfolioMetrics
import com.example.ui.components.MetricTile
import com.example.ui.components.QuantumGlassCard
import com.example.ui.theme.QuantumAmber
import com.example.ui.theme.QuantumAmberBg
import com.example.ui.theme.QuantumBearish
import com.example.ui.theme.QuantumBullish
import com.example.ui.theme.QuantumCyan
import com.example.ui.theme.QuantumGlassBorder
import com.example.ui.theme.QuantumObsidian
import com.example.ui.theme.QuantumSurfaceElevated
import com.example.ui.theme.QuantumTextMuted
import com.example.ui.theme.QuantumTextSecondary
import java.util.Locale
import kotlin.math.max

@Composable
fun AnalyticsBacktestScreen(
    symbol: MarketSymbol,
    metrics: PortfolioMetrics,
    tradeLogs: List<TradeLogDoc>,
    backtestReport: BacktestReport?,
    backtestLoading: Boolean,
    savedBacktests: List<BacktestRunDoc>,
    onRunBacktest: (BacktestStrategy, Timeframe, Double, Double, Double) -> Unit
) {
    var selectedTab by remember { mutableIntStateOf(0) }

    Column(modifier = Modifier.fillMaxSize()) {
        TabRow(
            selectedTabIndex = selectedTab,
            containerColor = QuantumObsidian,
            contentColor = QuantumCyan
        ) {
            Tab(
                selected = selectedTab == 0,
                onClick = { selectedTab = 0 },
                text = { Text("Performance Analytics") }
            )
            Tab(
                selected = selectedTab == 1,
                onClick = { selectedTab = 1 },
                text = { Text("Backtesting Engine") }
            )
        }

        if (selectedTab == 0) {
            PerformanceTab(metrics, tradeLogs)
        } else {
            BacktestingTab(symbol, backtestReport, backtestLoading, savedBacktests, onRunBacktest)
        }
    }
}

@Composable
private fun PerformanceTab(
    metrics: PortfolioMetrics,
    tradeLogs: List<TradeLogDoc>
) {
    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(12.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        QuantumGlassCard {
            Text("PORTFOLIO PERFORMANCE (REAL BROKER/DEMO HISTORY)", style = MaterialTheme.typography.titleMedium, color = QuantumCyan)
            Spacer(Modifier.height(10.dp))
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                MetricTile("TOTAL TRADES", metrics.totalTrades.toString(), modifier = Modifier.weight(1f))
                MetricTile("WIN RATE", String.format(Locale.US, "%.1f%%", metrics.winRatePct), QuantumBullish, modifier = Modifier.weight(1f))
                MetricTile("PROFIT FACTOR", String.format(Locale.US, "%.2f", metrics.profitFactor), QuantumCyan, modifier = Modifier.weight(1f))
            }
            Spacer(Modifier.height(8.dp))
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                val netCol = if (metrics.netRealizedPnL >= 0) QuantumBullish else QuantumBearish
                MetricTile("NET P/L", String.format(Locale.US, "$%+.2f", metrics.netRealizedPnL), netCol, modifier = Modifier.weight(1f))
                MetricTile("MAX DD%", String.format(Locale.US, "%.2f%%", metrics.maxDrawdownPct), QuantumAmber, modifier = Modifier.weight(1f))
                MetricTile("PAYOFF", String.format(Locale.US, "$%.2f", metrics.expectedPayoff), modifier = Modifier.weight(1f))
            }
            Spacer(Modifier.height(8.dp))
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                MetricTile("AVG WIN", String.format(Locale.US, "$%.2f", metrics.averageWin), QuantumBullish, modifier = Modifier.weight(1f))
                MetricTile("AVG LOSS", String.format(Locale.US, "$%.2f", metrics.averageLoss), QuantumBearish, modifier = Modifier.weight(1f))
                MetricTile("RECOVERY", String.format(Locale.US, "%.2f", metrics.recoveryFactor), modifier = Modifier.weight(1f))
            }
        }

        QuantumGlassCard {
            Text("CUMULATIVE P/L EQUITY CURVE", style = MaterialTheme.typography.titleMedium)
            Spacer(Modifier.height(8.dp))
            EquityCurveCanvas(metrics.equityCurve, color = QuantumBullish)
        }

        if (metrics.symbolBreakdown.isNotEmpty()) {
            QuantumGlassCard {
                Text("SYMBOL & SESSION BREAKDOWN", style = MaterialTheme.typography.titleMedium)
                Spacer(Modifier.height(6.dp))
                metrics.symbolBreakdown.forEach { (sym, pnl) ->
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                        Text(sym, style = MaterialTheme.typography.bodyMedium)
                        Text(
                            String.format(Locale.US, "$%+.2f", pnl),
                            style = MaterialTheme.typography.labelLarge,
                            color = if (pnl >= 0) QuantumBullish else QuantumBearish
                        )
                    }
                }
                Spacer(Modifier.height(6.dp))
                metrics.sessionBreakdown.forEach { (sess, pnl) ->
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                        Text("Session: $sess", style = MaterialTheme.typography.bodyMedium, color = QuantumTextSecondary)
                        Text(
                            String.format(Locale.US, "$%+.2f", pnl),
                            style = MaterialTheme.typography.labelMedium,
                            color = if (pnl >= 0) QuantumBullish else QuantumBearish
                        )
                    }
                }
            }
        }

        QuantumGlassCard {
            Text("CLOSED TRADE HISTORY (${tradeLogs.size})", style = MaterialTheme.typography.titleMedium)
            Spacer(Modifier.height(6.dp))
            if (tradeLogs.isEmpty()) {
                Text("No closed trades recorded yet. Execute and close trades in Demo or Live mode to populate verified analytics.", style = MaterialTheme.typography.bodyMedium, color = QuantumTextMuted)
            } else {
                tradeLogs.take(15).forEach { t ->
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(vertical = 4.dp)
                            .clip(RoundedCornerShape(8.dp))
                            .background(QuantumSurfaceElevated)
                            .padding(8.dp),
                        horizontalArrangement = Arrangement.SpaceBetween
                    ) {
                        Column {
                            Text("${t.side} ${t.symbol} (${t.accountMode})", style = MaterialTheme.typography.labelLarge)
                            Text("${t.closeReason} • Vol ${t.volume}", style = MaterialTheme.typography.labelSmall, color = QuantumTextMuted)
                        }
                        Text(
                            String.format(Locale.US, "$%+.2f", t.realizedPnL),
                            style = MaterialTheme.typography.labelLarge,
                            color = if (t.realizedPnL >= 0) QuantumBullish else QuantumBearish,
                            fontWeight = FontWeight.Bold
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun BacktestingTab(
    symbol: MarketSymbol,
    report: BacktestReport?,
    loading: Boolean,
    savedRuns: List<BacktestRunDoc>,
    onRunBacktest: (BacktestStrategy, Timeframe, Double, Double, Double) -> Unit
) {
    var selectedStrategy by remember { mutableStateOf(BacktestStrategy.EMA_SLOPE_ATR) }
    var selectedTf by remember { mutableStateOf(Timeframe.M15) }
    var spreadBps by remember { mutableStateOf("4.0") }
    var commBps by remember { mutableStateOf("4.0") }
    var slipBps by remember { mutableStateOf("2.0") }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(12.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        QuantumGlassCard {
            Text("WALK-FORWARD BACKTESTING ENGINE (${symbol.symbol})", style = MaterialTheme.typography.titleMedium, color = QuantumCyan)
            Spacer(Modifier.height(6.dp))
            BacktestStrategy.entries.forEach { strat ->
                FilterChip(
                    selected = selectedStrategy == strat,
                    onClick = { selectedStrategy = strat },
                    label = { Text(strat.label) },
                    modifier = Modifier.padding(end = 6.dp)
                )
            }
            Spacer(Modifier.height(6.dp))
            Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                listOf(Timeframe.M5, Timeframe.M15, Timeframe.H1, Timeframe.H4).forEach { tf ->
                    FilterChip(
                        selected = selectedTf == tf,
                        onClick = { selectedTf = tf },
                        label = { Text(tf.label) }
                    )
                }
            }
            Spacer(Modifier.height(6.dp))
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(
                    value = spreadBps,
                    onValueChange = { spreadBps = it },
                    label = { Text("Spread (bps)") },
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                    modifier = Modifier.weight(1f)
                )
                OutlinedTextField(
                    value = commBps,
                    onValueChange = { commBps = it },
                    label = { Text("Comm (bps)") },
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                    modifier = Modifier.weight(1f)
                )
                OutlinedTextField(
                    value = slipBps,
                    onValueChange = { slipBps = it },
                    label = { Text("Slippage") },
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                    modifier = Modifier.weight(1f)
                )
            }
            Spacer(Modifier.height(10.dp))
            Button(
                onClick = {
                    onRunBacktest(
                        selectedStrategy,
                        selectedTf,
                        spreadBps.toDoubleOrNull() ?: 4.0,
                        commBps.toDoubleOrNull() ?: 4.0,
                        slipBps.toDoubleOrNull() ?: 2.0
                    )
                },
                enabled = !loading,
                colors = ButtonDefaults.buttonColors(containerColor = QuantumCyan, contentColor = QuantumObsidian),
                modifier = Modifier.fillMaxWidth().testTag("run_backtest_button")
            ) {
                if (loading) {
                    CircularProgressIndicator(modifier = Modifier.size(20.dp), color = QuantumObsidian, strokeWidth = 2.dp)
                } else {
                    Text("Run Walk-Forward Backtest", fontWeight = FontWeight.Bold)
                }
            }
        }

        if (report != null) {
            QuantumGlassCard(borderColor = QuantumAmber) {
                Text(
                    text = report.disclaimer,
                    style = MaterialTheme.typography.labelSmall,
                    color = QuantumAmber,
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(6.dp))
                        .background(QuantumAmberBg)
                        .padding(6.dp)
                )
                Spacer(Modifier.height(8.dp))
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    MetricTile("TRADES", report.totalTrades.toString(), modifier = Modifier.weight(1f))
                    MetricTile("WIN RATE", String.format(Locale.US, "%.1f%%", report.winRatePct), QuantumBullish, modifier = Modifier.weight(1f))
                    MetricTile("OOS WIN%", String.format(Locale.US, "%.1f%%", report.outOfSampleWinRatePct), QuantumCyan, modifier = Modifier.weight(1f))
                }
                Spacer(Modifier.height(8.dp))
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    val retCol = if (report.netReturnPct >= 0) QuantumBullish else QuantumBearish
                    MetricTile("NET RETURN", String.format(Locale.US, "%+.2f%%", report.netReturnPct), retCol, modifier = Modifier.weight(1f))
                    MetricTile("PROFIT FACTOR", String.format(Locale.US, "%.2f", report.profitFactor), modifier = Modifier.weight(1f))
                    MetricTile("MAX DD", String.format(Locale.US, "%.2f%%", report.maxDrawdownPct), QuantumBearish, modifier = Modifier.weight(1f))
                }
                Spacer(Modifier.height(10.dp))
                EquityCurveCanvas(report.equityCurve, color = QuantumCyan)
                Spacer(Modifier.height(8.dp))
                Text("TRADE-BY-TRADE LOG (LATEST 12)", style = MaterialTheme.typography.labelMedium, color = QuantumTextSecondary)
                report.trades.takeLast(12).reversed().forEach { tr ->
                    Row(
                        modifier = Modifier.fillMaxWidth().padding(vertical = 2.dp),
                        horizontalArrangement = Arrangement.SpaceBetween
                    ) {
                        Text(
                            "#${tr.index} ${tr.side} [${if (tr.outOfSample) "OOS" else "IS"}] (${tr.exitReason})",
                            style = MaterialTheme.typography.labelSmall,
                            color = QuantumTextSecondary
                        )
                        Text(
                            String.format(Locale.US, "$%+.2f", tr.pnlDollar),
                            style = MaterialTheme.typography.labelSmall,
                            color = if (tr.pnlDollar >= 0) QuantumBullish else QuantumBearish
                        )
                    }
                }
            }
        }

        if (savedRuns.isNotEmpty()) {
            QuantumGlassCard {
                Text("SAVED BACKTEST RUNS", style = MaterialTheme.typography.titleMedium)
                Spacer(Modifier.height(6.dp))
                savedRuns.take(8).forEach { run ->
                    Row(
                        modifier = Modifier.fillMaxWidth().padding(vertical = 3.dp),
                        horizontalArrangement = Arrangement.SpaceBetween
                    ) {
                        Text("${run.symbol} ${run.timeframe} • ${run.strategyName}", style = MaterialTheme.typography.labelSmall)
                        Text(
                            String.format(Locale.US, "%+.1f%% (PF %.2f)", run.netReturnPct, run.profitFactor),
                            style = MaterialTheme.typography.labelSmall,
                            color = if (run.netReturnPct >= 0) QuantumBullish else QuantumBearish
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun EquityCurveCanvas(points: List<Double>, color: Color) {
    Canvas(
        modifier = Modifier
            .fillMaxWidth()
            .height(120.dp)
            .clip(RoundedCornerShape(10.dp))
            .background(QuantumObsidian)
            .border(1.dp, QuantumGlassBorder, RoundedCornerShape(10.dp))
            .padding(8.dp)
    ) {
        if (points.size < 2) return@Canvas
        val minVal = points.minOrNull() ?: 0.0
        val maxVal = points.maxOrNull() ?: 1.0
        val range = max(1e-6, maxVal - minVal)
        val path = Path()
        points.forEachIndexed { idx, v ->
            val x = (idx.toFloat() / (points.size - 1).coerceAtLeast(1)) * size.width
            val y = size.height - (((v - minVal) / range).toFloat() * size.height)
            if (idx == 0) path.moveTo(x, y) else path.lineTo(x, y)
        }
        drawPath(path, color = color, style = Stroke(3f))
    }
}
