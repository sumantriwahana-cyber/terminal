package com.example.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.TrendingDown
import androidx.compose.material.icons.automirrored.filled.TrendingUp
import androidx.compose.material.icons.filled.AutoAwesome
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.FilterChip
import androidx.compose.material3.FilterChipDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import com.example.data.firebase.RiskSettingsDoc
import com.example.domain.model.Candle
import com.example.domain.model.ExecutionSource
import com.example.domain.model.MarketSymbol
import com.example.domain.model.MarketTick
import com.example.domain.model.OpenPosition
import com.example.domain.model.OrderSide
import com.example.domain.model.OrderType
import com.example.domain.model.Timeframe
import com.example.domain.model.TradingMode
import com.example.domain.quant.IndicatorBundle
import com.example.domain.quant.QuantumSignal
import com.example.domain.quant.SignalAction
import com.example.ui.ChartOverlayConfig
import com.example.ui.ChartType
import com.example.ui.OscillatorPane
import com.example.ui.components.LiveModeConfirmationDialog
import com.example.ui.components.MetricTile
import com.example.ui.components.QuantumChartCanvas
import com.example.ui.components.QuantumGlassCard
import com.example.ui.components.formatPrice
import com.example.ui.theme.QuantumAmber
import com.example.ui.theme.QuantumBearish
import com.example.ui.theme.QuantumBearishBg
import com.example.ui.theme.QuantumBullish
import com.example.ui.theme.QuantumBullishBg
import com.example.ui.theme.QuantumCyan
import com.example.ui.theme.QuantumGlassBorder
import com.example.ui.theme.QuantumObsidian
import com.example.ui.theme.QuantumSurfaceElevated
import com.example.ui.theme.QuantumTextMuted
import com.example.ui.theme.QuantumTextSecondary
import java.util.Locale

@Composable
fun TerminalScreen(
    selectedSymbol: MarketSymbol,
    selectedTimeframe: Timeframe,
    tick: MarketTick?,
    candles: List<Candle>,
    indicators: IndicatorBundle?,
    signal: QuantumSignal?,
    openPositions: List<OpenPosition>,
    chartConfig: ChartOverlayConfig,
    tradingMode: TradingMode,
    riskSettings: RiskSettingsDoc,
    onSelectSymbol: (MarketSymbol) -> Unit,
    onSelectTimeframe: (Timeframe) -> Unit,
    onUpdateChartConfig: ((ChartOverlayConfig) -> ChartOverlayConfig) -> Unit,
    onSelectMode: (TradingMode) -> Unit,
    onSubmitOrder: (OrderSide, OrderType, Double, Double?, Double, Double, Boolean, ExecutionSource) -> Unit,
    onToggleAutoTrading: (Boolean) -> Unit,
    calculateRecommendedVolume: (Double, Double) -> Double
) {
    var showLiveConfirm by remember { mutableStateOf(false) }
    var selectedOrderType by remember { mutableStateOf(OrderType.MARKET) }
    var volumeInput by remember(selectedSymbol.symbol) { mutableStateOf("0.05") }
    var limitPriceInput by remember(selectedSymbol.symbol) { mutableStateOf("") }
    var slInput by remember(selectedSymbol.symbol) { mutableStateOf("") }
    var tpInput by remember(selectedSymbol.symbol) { mutableStateOf("") }
    var trailingStopChecked by remember { mutableStateOf(riskSettings.trailingStopEnabled) }

    if (showLiveConfirm) {
        LiveModeConfirmationDialog(
            onConfirm = {
                showLiveConfirm = false
                onSelectMode(TradingMode.LIVE)
            },
            onDismiss = { showLiveConfirm = false }
        )
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(12.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        // 1. Symbol Selector Strip
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .horizontalScroll(rememberScrollState()),
            horizontalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            MarketSymbol.DEFAULT_SYMBOLS.forEach { sym ->
                val isSelected = sym.symbol == selectedSymbol.symbol
                Box(
                    modifier = Modifier
                        .clip(RoundedCornerShape(12.dp))
                        .background(if (isSelected) QuantumCyan.copy(alpha = 0.18f) else QuantumSurfaceElevated)
                        .border(
                            1.dp,
                            if (isSelected) QuantumCyan else QuantumGlassBorder,
                            RoundedCornerShape(12.dp)
                        )
                        .clickable { onSelectSymbol(sym) }
                        .padding(horizontal = 14.dp, vertical = 10.dp)
                        .testTag("symbol_chip_${sym.symbol}")
                ) {
                    Text(
                        text = sym.displayName,
                        style = MaterialTheme.typography.labelLarge,
                        color = if (isSelected) QuantumCyan else MaterialTheme.colorScheme.onSurface
                    )
                }
            }
        }

        // 2. Market Overview Card (Live Bid / Ask / Spread / 24h High & Low / Session)
        QuantumGlassCard {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Column {
                    Text(
                        text = selectedSymbol.displayName,
                        style = MaterialTheme.typography.titleLarge,
                        color = MaterialTheme.colorScheme.onSurface
                    )
                    Text(
                        text = if (tick != null) "${tick.marketSession} • ${tick.marketStatus}" else "Connecting feed...",
                        style = MaterialTheme.typography.labelSmall,
                        color = QuantumTextSecondary
                    )
                }
                if (tick != null) {
                    val chgPos = tick.changePct24h >= 0.0
                    Column(horizontalAlignment = Alignment.End) {
                        Text(
                            text = formatPrice(tick.last, selectedSymbol.priceDecimals),
                            style = MaterialTheme.typography.headlineMedium,
                            color = if (chgPos) QuantumBullish else QuantumBearish,
                            fontWeight = FontWeight.Bold
                        )
                        Text(
                            text = String.format(Locale.US, "%+.2f%% (24h)", tick.changePct24h),
                            style = MaterialTheme.typography.labelMedium,
                            color = if (chgPos) QuantumBullish else QuantumBearish
                        )
                    }
                }
            }

            Spacer(Modifier.height(10.dp))
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                MetricTile(
                    label = "BID",
                    value = tick?.let { formatPrice(it.bid, selectedSymbol.priceDecimals) } ?: "—",
                    valueColor = QuantumBearish,
                    modifier = Modifier.weight(1f)
                )
                MetricTile(
                    label = "ASK",
                    value = tick?.let { formatPrice(it.ask, selectedSymbol.priceDecimals) } ?: "—",
                    valueColor = QuantumBullish,
                    modifier = Modifier.weight(1f)
                )
                MetricTile(
                    label = "SPREAD",
                    value = tick?.let { String.format(Locale.US, "%.2f pips", it.spreadPips) } ?: "—",
                    valueColor = QuantumCyan,
                    modifier = Modifier.weight(1f)
                )
            }
            Spacer(Modifier.height(8.dp))
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                MetricTile(
                    label = "24H HIGH",
                    value = tick?.let { formatPrice(it.high24h, selectedSymbol.priceDecimals) } ?: "—",
                    modifier = Modifier.weight(1f)
                )
                MetricTile(
                    label = "24H LOW",
                    value = tick?.let { formatPrice(it.low24h, selectedSymbol.priceDecimals) } ?: "—",
                    modifier = Modifier.weight(1f)
                )
                MetricTile(
                    label = "SOURCE",
                    value = tick?.providerName ?: "Syncing",
                    modifier = Modifier.weight(1f)
                )
            }
        }

        // 3. Timeframe & Chart Type Bar
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .horizontalScroll(rememberScrollState()),
            horizontalArrangement = Arrangement.spacedBy(6.dp)
        ) {
            Timeframe.entries.forEach { tf ->
                FilterChip(
                    selected = tf == selectedTimeframe,
                    onClick = { onSelectTimeframe(tf) },
                    label = { Text(tf.label, style = MaterialTheme.typography.labelMedium) },
                    colors = FilterChipDefaults.filterChipColors(
                        selectedContainerColor = QuantumCyan.copy(alpha = 0.2f),
                        selectedLabelColor = QuantumCyan
                    ),
                    modifier = Modifier.testTag("tf_chip_${tf.label}")
                )
            }
        }

        // 4. Interactive Candlestick + EMA Slope + Indicator Chart
        QuantumChartCanvas(
            candles = candles,
            indicators = indicators,
            signal = signal,
            openPositions = openPositions.filter { it.symbol == selectedSymbol.symbol },
            config = chartConfig,
            priceDecimals = selectedSymbol.priceDecimals
        )

        // 5. Chart Overlays & Oscillator Selector
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .horizontalScroll(rememberScrollState()),
            horizontalArrangement = Arrangement.spacedBy(6.dp)
        ) {
            ChartType.entries.forEach { ct ->
                FilterChip(
                    selected = chartConfig.chartType == ct,
                    onClick = { onUpdateChartConfig { it.copy(chartType = ct) } },
                    label = { Text(ct.label, style = MaterialTheme.typography.labelSmall) }
                )
            }
            FilterChip(
                selected = chartConfig.showEma9And21,
                onClick = { onUpdateChartConfig { it.copy(showEma9And21 = !it.showEma9And21) } },
                label = { Text("EMA 9/21", style = MaterialTheme.typography.labelSmall) }
            )
            FilterChip(
                selected = chartConfig.showVwap,
                onClick = { onUpdateChartConfig { it.copy(showVwap = !it.showVwap) } },
                label = { Text("VWAP", style = MaterialTheme.typography.labelSmall) }
            )
            FilterChip(
                selected = chartConfig.showBollinger,
                onClick = { onUpdateChartConfig { it.copy(showBollinger = !it.showBollinger) } },
                label = { Text("Bollinger", style = MaterialTheme.typography.labelSmall) }
            )
            FilterChip(
                selected = chartConfig.showParabolicSar,
                onClick = { onUpdateChartConfig { it.copy(showParabolicSar = !it.showParabolicSar) } },
                label = { Text("SAR", style = MaterialTheme.typography.labelSmall) }
            )
            FilterChip(
                selected = chartConfig.showIchimoku,
                onClick = { onUpdateChartConfig { it.copy(showIchimoku = !it.showIchimoku) } },
                label = { Text("Ichimoku", style = MaterialTheme.typography.labelSmall) }
            )
        }

        Row(
            modifier = Modifier
                .fillMaxWidth()
                .horizontalScroll(rememberScrollState()),
            horizontalArrangement = Arrangement.spacedBy(6.dp)
        ) {
            OscillatorPane.entries.forEach { osc ->
                FilterChip(
                    selected = chartConfig.oscillator == osc,
                    onClick = { onUpdateChartConfig { it.copy(oscillator = osc) } },
                    label = { Text(osc.label, style = MaterialTheme.typography.labelSmall) }
                )
            }
        }

        // 6. Live Trading Execution Panel
        QuantumGlassCard {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text(
                    "Order Execution Engine",
                    style = MaterialTheme.typography.titleLarge,
                    color = MaterialTheme.colorScheme.onSurface
                )
                if (signal != null && signal.action != SignalAction.WAIT) {
                    OutlinedButton(
                        onClick = {
                            slInput = formatPrice(signal.stopLoss, selectedSymbol.priceDecimals)
                            tpInput = formatPrice(signal.takeProfit, selectedSymbol.priceDecimals)
                            val recVol = calculateRecommendedVolume(signal.entryPrice, signal.stopLoss)
                            volumeInput = String.format(Locale.US, "%.3f", recVol)
                        },
                        modifier = Modifier.testTag("ai_fill_levels_button")
                    ) {
                        Icon(Icons.Default.AutoAwesome, contentDescription = null, modifier = Modifier.height(16.dp))
                        Spacer(Modifier.width(4.dp))
                        Text("AI SL/TP", style = MaterialTheme.typography.labelSmall)
                    }
                }
            }

            Spacer(Modifier.height(8.dp))
            // Mode Switcher: ANALYSIS / DEMO / LIVE
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                TradingMode.entries.forEach { mode ->
                    val active = tradingMode == mode
                    val col = when (mode) {
                        TradingMode.ANALYSIS -> QuantumCyan
                        TradingMode.DEMO -> QuantumAmber
                        TradingMode.LIVE -> QuantumBearish
                    }
                    Box(
                        modifier = Modifier
                            .weight(1f)
                            .clip(RoundedCornerShape(10.dp))
                            .background(if (active) col.copy(alpha = 0.2f) else QuantumSurfaceElevated)
                            .border(1.dp, if (active) col else QuantumGlassBorder, RoundedCornerShape(10.dp))
                            .clickable {
                                if (mode == TradingMode.LIVE) {
                                    showLiveConfirm = true
                                } else {
                                    onSelectMode(mode)
                                }
                            }
                            .padding(vertical = 10.dp)
                            .testTag("mode_tab_${mode.name}"),
                        contentAlignment = Alignment.Center
                    ) {
                        Text(
                            text = mode.label,
                            style = MaterialTheme.typography.labelMedium,
                            color = if (active) col else QuantumTextSecondary,
                            fontWeight = FontWeight.Bold
                        )
                    }
                }
            }

            Spacer(Modifier.height(10.dp))
            // Order Type Chips
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .horizontalScroll(rememberScrollState()),
                horizontalArrangement = Arrangement.spacedBy(6.dp)
            ) {
                OrderType.entries.forEach { ot ->
                    FilterChip(
                        selected = selectedOrderType == ot,
                        onClick = { selectedOrderType = ot },
                        label = { Text(ot.label, style = MaterialTheme.typography.labelSmall) }
                    )
                }
            }

            Spacer(Modifier.height(8.dp))
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                OutlinedTextField(
                    value = volumeInput,
                    onValueChange = { volumeInput = it },
                    label = { Text("Volume / Lot") },
                    singleLine = true,
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                    modifier = Modifier.weight(1f).testTag("order_volume_input")
                )
                if (selectedOrderType != OrderType.MARKET) {
                    OutlinedTextField(
                        value = limitPriceInput,
                        onValueChange = { limitPriceInput = it },
                        label = { Text("Trigger Price") },
                        singleLine = true,
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                        modifier = Modifier.weight(1f)
                    )
                }
            }

            Spacer(Modifier.height(8.dp))
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                OutlinedTextField(
                    value = slInput,
                    onValueChange = { slInput = it },
                    label = { Text("Stop Loss") },
                    singleLine = true,
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                    modifier = Modifier.weight(1f).testTag("order_sl_input")
                )
                OutlinedTextField(
                    value = tpInput,
                    onValueChange = { tpInput = it },
                    label = { Text("Take Profit") },
                    singleLine = true,
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                    modifier = Modifier.weight(1f).testTag("order_tp_input")
                )
            }

            Spacer(Modifier.height(8.dp))
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Column {
                    Text("Trailing Stop", style = MaterialTheme.typography.bodyMedium)
                    Text("Auto-trails SL in profit", style = MaterialTheme.typography.labelSmall, color = QuantumTextMuted)
                }
                Switch(
                    checked = trailingStopChecked,
                    onCheckedChange = { trailingStopChecked = it }
                )
            }

            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Column {
                    Text("Auto Trading (OFF by default)", style = MaterialTheme.typography.bodyMedium)
                    Text(
                        "Requires DEMO/LIVE mode + Risk Gate approval",
                        style = MaterialTheme.typography.labelSmall,
                        color = QuantumTextMuted
                    )
                }
                Switch(
                    checked = riskSettings.autoTradingEnabled,
                    enabled = tradingMode != TradingMode.ANALYSIS && !riskSettings.emergencyStopActive,
                    onCheckedChange = onToggleAutoTrading,
                    modifier = Modifier.testTag("auto_trading_switch")
                )
            }

            Spacer(Modifier.height(10.dp))
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                val vol = volumeInput.toDoubleOrNull() ?: 0.05
                val trig = limitPriceInput.toDoubleOrNull()
                val sl = slInput.toDoubleOrNull() ?: 0.0
                val tp = tpInput.toDoubleOrNull() ?: 0.0

                Button(
                    onClick = {
                        onSubmitOrder(
                            OrderSide.BUY,
                            selectedOrderType,
                            vol,
                            trig,
                            sl,
                            tp,
                            trailingStopChecked,
                            ExecutionSource.MANUAL
                        )
                    },
                    colors = ButtonDefaults.buttonColors(
                        containerColor = QuantumBullish,
                        contentColor = QuantumObsidian
                    ),
                    shape = RoundedCornerShape(12.dp),
                    modifier = Modifier
                        .weight(1f)
                        .height(52.dp)
                        .testTag("buy_order_button")
                ) {
                    Icon(Icons.AutoMirrored.Filled.TrendingUp, contentDescription = null)
                    Spacer(Modifier.width(6.dp))
                    Text("BUY", fontWeight = FontWeight.Bold)
                }

                Button(
                    onClick = {
                        onSubmitOrder(
                            OrderSide.SELL,
                            selectedOrderType,
                            vol,
                            trig,
                            sl,
                            tp,
                            trailingStopChecked,
                            ExecutionSource.MANUAL
                        )
                    },
                    colors = ButtonDefaults.buttonColors(
                        containerColor = QuantumBearish,
                        contentColor = MaterialTheme.colorScheme.onError
                    ),
                    shape = RoundedCornerShape(12.dp),
                    modifier = Modifier
                        .weight(1f)
                        .height(52.dp)
                        .testTag("sell_order_button")
                ) {
                    Icon(Icons.AutoMirrored.Filled.TrendingDown, contentDescription = null)
                    Spacer(Modifier.width(6.dp))
                    Text("SELL", fontWeight = FontWeight.Bold)
                }
            }

            if (tradingMode == TradingMode.ANALYSIS) {
                Spacer(Modifier.height(8.dp))
                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(8.dp))
                        .background(QuantumSurfaceElevated)
                        .padding(8.dp)
                ) {
                    Text(
                        text = "ANALYSIS MODE ACTIVE — Switch to DEMO or LIVE above to execute orders.",
                        style = MaterialTheme.typography.labelSmall,
                        color = QuantumCyan
                    )
                }
            }
        }
    }
}
