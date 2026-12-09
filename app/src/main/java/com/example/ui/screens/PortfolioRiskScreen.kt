package com.example.ui.screens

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
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.FilterChip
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
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import com.example.data.firebase.RiskSettingsDoc
import com.example.domain.model.BrokerAccountInfo
import com.example.domain.model.OpenPosition
import com.example.domain.model.OrderSide
import com.example.domain.model.PendingOrder
import com.example.domain.model.RiskAuditEvent
import com.example.domain.model.TradingMode
import com.example.ui.components.MetricTile
import com.example.ui.components.QuantumGlassCard
import com.example.ui.components.formatCurrency
import com.example.ui.components.formatPrice
import com.example.ui.theme.QuantumAmber
import com.example.ui.theme.QuantumBearish
import com.example.ui.theme.QuantumBearishBg
import com.example.ui.theme.QuantumBullish
import com.example.ui.theme.QuantumCyan
import com.example.ui.theme.QuantumGlassBorder
import com.example.ui.theme.QuantumObsidian
import com.example.ui.theme.QuantumSurface
import com.example.ui.theme.QuantumSurfaceElevated
import com.example.ui.theme.QuantumTextMuted
import com.example.ui.theme.QuantumTextSecondary
import java.util.Locale

@Composable
fun PortfolioRiskScreen(
    brokerAccount: BrokerAccountInfo,
    openPositions: List<OpenPosition>,
    pendingOrders: List<PendingOrder>,
    riskSettings: RiskSettingsDoc,
    riskAuditEvents: List<RiskAuditEvent>,
    useMt5Gateway: Boolean,
    hasSavedBrokerToken: Boolean,
    onConnectBroker: (Boolean, String, String, String, TradingMode, Double, Int, String) -> Unit,
    onDisconnectBroker: () -> Unit,
    onClosePosition: (String, Double) -> Unit,
    onModifySlTp: (String, Double, Double) -> Unit,
    onCloseAll: () -> Unit,
    onSaveRiskSettings: (RiskSettingsDoc) -> Unit,
    onReleaseEmergencyStop: () -> Unit
) {
    var gatewayUrl by remember { mutableStateOf("") }
    var accountLogin by remember { mutableStateOf("") }
    var apiToken by remember { mutableStateOf("") }
    var selectedMt5 by remember(useMt5Gateway) { mutableStateOf(useMt5Gateway) }
    var selectedConnectMode by remember { mutableStateOf(TradingMode.DEMO) }
    var demoBalanceText by remember { mutableStateOf("25000") }

    // Editable risk inputs
    var riskPctText by remember(riskSettings) { mutableStateOf(riskSettings.riskPercentage.toString()) }
    var maxPositionsText by remember(riskSettings) { mutableStateOf(riskSettings.maxOpenPositions.toString()) }
    var maxDailyLossText by remember(riskSettings) { mutableStateOf(riskSettings.maxDailyLossPct.toString()) }
    var maxDdText by remember(riskSettings) { mutableStateOf(riskSettings.maxEquityDrawdownPct.toString()) }
    var maxSpreadText by remember(riskSettings) { mutableStateOf(riskSettings.maxSpreadPips.toString()) }
    var maxVolText by remember(riskSettings) { mutableStateOf(riskSettings.maxOrderVolume.toString()) }
    var useRiskSizing by remember(riskSettings) { mutableStateOf(riskSettings.useRiskSizing) }

    var editingPosition by remember { mutableStateOf<OpenPosition?>(null) }
    var editSlText by remember { mutableStateOf("") }
    var editTpText by remember { mutableStateOf("") }

    if (editingPosition != null) {
        val pos = editingPosition!!
        AlertDialog(
            onDismissRequest = { editingPosition = null },
            containerColor = QuantumSurface,
            title = { Text("Modify ${pos.symbol} (${pos.ticket})") },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(
                        value = editSlText,
                        onValueChange = { editSlText = it },
                        label = { Text("Stop Loss") },
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal)
                    )
                    OutlinedTextField(
                        value = editTpText,
                        onValueChange = { editTpText = it },
                        label = { Text("Take Profit") },
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal)
                    )
                }
            },
            confirmButton = {
                Button(onClick = {
                    val sl = editSlText.toDoubleOrNull() ?: pos.stopLoss
                    val tp = editTpText.toDoubleOrNull() ?: pos.takeProfit
                    onModifySlTp(pos.ticket, sl, tp)
                    editingPosition = null
                }) { Text("Save") }
            },
            dismissButton = {
                OutlinedButton(onClick = { editingPosition = null }) { Text("Cancel") }
            }
        )
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(12.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        // 1. Account Overview
        QuantumGlassCard {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text("ACCOUNT OVERVIEW", style = MaterialTheme.typography.titleMedium, color = QuantumCyan)
                Text(
                    text = "${brokerAccount.accountMode.label} • ${brokerAccount.providerName}",
                    style = MaterialTheme.typography.labelSmall,
                    color = if (brokerAccount.accountMode == TradingMode.LIVE) QuantumBearish else QuantumAmber
                )
            }
            Spacer(Modifier.height(10.dp))
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                MetricTile("BALANCE", formatCurrency(brokerAccount.balance, brokerAccount.currency), modifier = Modifier.weight(1f))
                MetricTile("EQUITY", formatCurrency(brokerAccount.equity, brokerAccount.currency), QuantumCyan, modifier = Modifier.weight(1f))
            }
            Spacer(Modifier.height(8.dp))
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                val flCol = if (brokerAccount.floatingPnL >= 0) QuantumBullish else QuantumBearish
                val dCol = if (brokerAccount.dailyPnL >= 0) QuantumBullish else QuantumBearish
                MetricTile("FLOATING P/L", formatCurrency(brokerAccount.floatingPnL, brokerAccount.currency), flCol, modifier = Modifier.weight(1f))
                MetricTile("DAILY P/L", formatCurrency(brokerAccount.dailyPnL, brokerAccount.currency), dCol, modifier = Modifier.weight(1f))
            }
            Spacer(Modifier.height(8.dp))
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                MetricTile("FREE MARGIN", formatCurrency(brokerAccount.freeMargin, brokerAccount.currency), modifier = Modifier.weight(1f))
                MetricTile("DRAWDOWN", String.format(Locale.US, "%.2f%%", brokerAccount.currentDrawdownPct), QuantumAmber, modifier = Modifier.weight(1f))
                MetricTile("LEVERAGE", "1:${brokerAccount.leverage}", modifier = Modifier.weight(1f))
            }
        }

        // 2. Open Positions & Pending Orders
        QuantumGlassCard {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text("OPEN POSITIONS (${openPositions.size})", style = MaterialTheme.typography.titleMedium)
                if (openPositions.isNotEmpty()) {
                    OutlinedButton(
                        onClick = onCloseAll,
                        modifier = Modifier.testTag("close_all_positions_button")
                    ) {
                        Text("Close All", color = QuantumBearish, style = MaterialTheme.typography.labelSmall)
                    }
                }
            }
            Spacer(Modifier.height(8.dp))
            if (openPositions.isEmpty()) {
                Text("No active positions open.", style = MaterialTheme.typography.bodyMedium, color = QuantumTextMuted)
            } else {
                openPositions.forEach { pos ->
                    val sideCol = if (pos.side == OrderSide.BUY) QuantumBullish else QuantumBearish
                    val pnlCol = if (pos.floatingPnL >= 0) QuantumBullish else QuantumBearish
                    Column(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(vertical = 4.dp)
                            .clip(RoundedCornerShape(10.dp))
                            .background(QuantumSurfaceElevated)
                            .border(1.dp, QuantumGlassBorder, RoundedCornerShape(10.dp))
                            .padding(10.dp)
                    ) {
                        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                            Text(
                                "${pos.side.name} ${pos.symbol} • ${pos.volume}",
                                style = MaterialTheme.typography.titleMedium,
                                color = sideCol,
                                fontWeight = FontWeight.Bold
                            )
                            Text(
                                String.format(Locale.US, "%+.2f", pos.floatingPnL),
                                style = MaterialTheme.typography.labelLarge,
                                color = pnlCol,
                                fontWeight = FontWeight.Bold
                            )
                        }
                        Text(
                            "Entry: ${formatPrice(pos.entryPrice, 4)} -> Mark: ${formatPrice(pos.currentPrice, 4)} | SL: ${formatPrice(pos.stopLoss, 4)} | TP: ${formatPrice(pos.takeProfit, 4)}",
                            style = MaterialTheme.typography.labelSmall,
                            color = QuantumTextSecondary
                        )
                        Spacer(Modifier.height(6.dp))
                        Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                            OutlinedButton(onClick = {
                                editingPosition = pos
                                editSlText = pos.stopLoss.toString()
                                editTpText = pos.takeProfit.toString()
                            }) { Text("SL/TP", style = MaterialTheme.typography.labelSmall) }
                            OutlinedButton(onClick = { onClosePosition(pos.ticket, 0.5) }) {
                                Text("Close 50%", style = MaterialTheme.typography.labelSmall)
                            }
                            Button(
                                onClick = { onClosePosition(pos.ticket, 1.0) },
                                colors = ButtonDefaults.buttonColors(containerColor = QuantumBearish)
                            ) { Text("Close", style = MaterialTheme.typography.labelSmall) }
                        }
                    }
                }
            }

            if (pendingOrders.isNotEmpty()) {
                Spacer(Modifier.height(8.dp))
                Text("PENDING ORDERS (${pendingOrders.size})", style = MaterialTheme.typography.labelMedium, color = QuantumCyan)
                pendingOrders.forEach { po ->
                    Text(
                        "${po.orderId}: ${po.orderType.label} ${po.symbol} ${po.volume} @ ${po.triggerPrice}",
                        style = MaterialTheme.typography.labelSmall,
                        color = QuantumTextSecondary
                    )
                }
            }
        }

        // 3. Broker & MT5 Gateway Connection
        QuantumGlassCard {
            Text("BROKER GATEWAY ADAPTER", style = MaterialTheme.typography.titleMedium, color = QuantumCyan)
            Spacer(Modifier.height(6.dp))
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                FilterChip(
                    selected = !selectedMt5,
                    onClick = { selectedMt5 = false },
                    label = { Text("Demo Paper (Live Feed)") }
                )
                FilterChip(
                    selected = selectedMt5,
                    onClick = { selectedMt5 = true },
                    label = { Text("MT5 / REST Gateway") }
                )
            }
            Spacer(Modifier.height(8.dp))
            if (selectedMt5) {
                OutlinedTextField(
                    value = gatewayUrl,
                    onValueChange = { gatewayUrl = it },
                    label = { Text("MT5 Gateway HTTPS URL") },
                    placeholder = { Text("https://mt5-bridge.yourdomain.com") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth()
                )
                Spacer(Modifier.height(6.dp))
                OutlinedTextField(
                    value = accountLogin,
                    onValueChange = { accountLogin = it },
                    label = { Text("Broker Account Login ID") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth()
                )
                Spacer(Modifier.height(6.dp))
                OutlinedTextField(
                    value = apiToken,
                    onValueChange = { apiToken = it },
                    label = {
                        Text(if (hasSavedBrokerToken) "Gateway Token (Encrypted in KeyStore)" else "Gateway Bearer Token")
                    },
                    visualTransformation = PasswordVisualTransformation(),
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth()
                )
                Spacer(Modifier.height(6.dp))
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    FilterChip(
                        selected = selectedConnectMode == TradingMode.DEMO,
                        onClick = { selectedConnectMode = TradingMode.DEMO },
                        label = { Text("MT5 DEMO") }
                    )
                    FilterChip(
                        selected = selectedConnectMode == TradingMode.LIVE,
                        onClick = { selectedConnectMode = TradingMode.LIVE },
                        label = { Text("MT5 LIVE") }
                    )
                }
            } else {
                OutlinedTextField(
                    value = demoBalanceText,
                    onValueChange = { demoBalanceText = it },
                    label = { Text("Demo Paper Balance (USD)") },
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth()
                )
            }

            Spacer(Modifier.height(10.dp))
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Button(
                    onClick = {
                        onConnectBroker(
                            selectedMt5,
                            gatewayUrl,
                            accountLogin,
                            apiToken,
                            if (selectedMt5) selectedConnectMode else TradingMode.DEMO,
                            demoBalanceText.toDoubleOrNull() ?: 25_000.0,
                            100,
                            "USD"
                        )
                    },
                    colors = ButtonDefaults.buttonColors(containerColor = QuantumCyan, contentColor = QuantumObsidian),
                    modifier = Modifier.weight(1f).testTag("connect_broker_button")
                ) {
                    Text("Connect", fontWeight = FontWeight.Bold)
                }
                OutlinedButton(
                    onClick = onDisconnectBroker,
                    modifier = Modifier.weight(1f)
                ) {
                    Text("Disconnect")
                }
            }
        }

        // 4. Independent Risk Management Guardrails
        QuantumGlassCard(borderColor = if (riskSettings.emergencyStopActive) QuantumBearish else QuantumGlassBorder) {
            Text("INDEPENDENT RISK GUARDRAILS", style = MaterialTheme.typography.titleMedium, color = QuantumAmber)
            Text(
                "AI engines cannot override these limits. Orders violating any limit are blocked.",
                style = MaterialTheme.typography.labelSmall,
                color = QuantumTextMuted
            )
            if (riskSettings.emergencyStopActive) {
                Spacer(Modifier.height(8.dp))
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(8.dp))
                        .background(QuantumBearishBg)
                        .padding(10.dp),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Text("EMERGENCY LOCK ACTIVE", color = QuantumBearish, fontWeight = FontWeight.Bold)
                    Button(onClick = onReleaseEmergencyStop) { Text("Unlock") }
                }
            }
            Spacer(Modifier.height(8.dp))
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text("Dynamic Risk % Position Sizing", style = MaterialTheme.typography.bodyMedium)
                Switch(checked = useRiskSizing, onCheckedChange = { useRiskSizing = it })
            }
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(
                    value = riskPctText,
                    onValueChange = { riskPctText = it },
                    label = { Text("Risk % / Trade") },
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                    modifier = Modifier.weight(1f)
                )
                OutlinedTextField(
                    value = maxPositionsText,
                    onValueChange = { maxPositionsText = it },
                    label = { Text("Max Positions") },
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                    modifier = Modifier.weight(1f)
                )
            }
            Spacer(Modifier.height(6.dp))
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(
                    value = maxDailyLossText,
                    onValueChange = { maxDailyLossText = it },
                    label = { Text("Max Daily Loss %") },
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                    modifier = Modifier.weight(1f)
                )
                OutlinedTextField(
                    value = maxDdText,
                    onValueChange = { maxDdText = it },
                    label = { Text("Max Drawdown %") },
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                    modifier = Modifier.weight(1f)
                )
            }
            Spacer(Modifier.height(6.dp))
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(
                    value = maxSpreadText,
                    onValueChange = { maxSpreadText = it },
                    label = { Text("Max Spread (pips)") },
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                    modifier = Modifier.weight(1f)
                )
                OutlinedTextField(
                    value = maxVolText,
                    onValueChange = { maxVolText = it },
                    label = { Text("Max Volume") },
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                    modifier = Modifier.weight(1f)
                )
            }
            Spacer(Modifier.height(10.dp))
            Button(
                onClick = {
                    onSaveRiskSettings(
                        riskSettings.copy(
                            useRiskSizing = useRiskSizing,
                            riskPercentage = (riskPctText.toDoubleOrNull() ?: 1.0).coerceIn(0.1, 10.0),
                            maxOpenPositions = (maxPositionsText.toLongOrNull() ?: 4L).coerceIn(1L, 50L),
                            maxDailyLossPct = (maxDailyLossText.toDoubleOrNull() ?: 3.0).coerceIn(0.5, 50.0),
                            maxEquityDrawdownPct = (maxDdText.toDoubleOrNull() ?: 10.0).coerceIn(1.0, 80.0),
                            maxSpreadPips = (maxSpreadText.toDoubleOrNull() ?: 35.0).coerceIn(0.1, 500.0),
                            maxOrderVolume = (maxVolText.toDoubleOrNull() ?: 5.0).coerceIn(0.01, 1000.0)
                        )
                    )
                },
                colors = ButtonDefaults.buttonColors(containerColor = QuantumCyan, contentColor = QuantumObsidian),
                modifier = Modifier.fillMaxWidth().testTag("save_risk_settings_button")
            ) {
                Text("Save Risk Guardrails", fontWeight = FontWeight.Bold)
            }

            if (riskAuditEvents.isNotEmpty()) {
                Spacer(Modifier.height(10.dp))
                Text("RECENT RISK VETO LOG", style = MaterialTheme.typography.labelMedium, color = QuantumBearish)
                riskAuditEvents.take(5).forEach { ev ->
                    Text(
                        "• [${ev.ruleName}] ${ev.symbol}: ${ev.reason}",
                        style = MaterialTheme.typography.labelSmall,
                        color = QuantumTextSecondary
                    )
                }
            }
        }
    }
}
