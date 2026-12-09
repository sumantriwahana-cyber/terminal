package com.example.ui.components

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Bolt
import androidx.compose.material.icons.filled.Notifications
import androidx.compose.material.icons.filled.Shield
import androidx.compose.material.icons.filled.Warning
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Badge
import androidx.compose.material3.BadgedBox
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.example.domain.model.BrokerAccountInfo
import com.example.domain.model.DataFeedHealth
import com.example.domain.model.FeedConnectionState
import com.example.domain.model.TradingMode
import com.example.ui.theme.QuantumAmber
import com.example.ui.theme.QuantumAmberBg
import com.example.ui.theme.QuantumBearish
import com.example.ui.theme.QuantumBearishBg
import com.example.ui.theme.QuantumBullish
import com.example.ui.theme.QuantumBullishBg
import com.example.ui.theme.QuantumCyan
import com.example.ui.theme.QuantumGlassBorder
import com.example.ui.theme.QuantumObsidian
import com.example.ui.theme.QuantumSurface
import com.example.ui.theme.QuantumSurfaceElevated
import com.example.ui.theme.QuantumTextMuted
import com.example.ui.theme.QuantumTextSecondary
import kotlinx.coroutines.delay
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone

@Composable
fun QuantumGlassCard(
    modifier: Modifier = Modifier,
    borderColor: Color = QuantumGlassBorder,
    content: @Composable ColumnScope.() -> Unit
) {
    Surface(
        modifier = modifier.fillMaxWidth(),
        shape = MaterialTheme.shapes.medium,
        color = QuantumSurface.copy(alpha = 0.92f),
        border = BorderStroke(1.dp, borderColor.copy(alpha = 0.7f)),
        tonalElevation = 2.dp
    ) {
        Column(
            modifier = Modifier.padding(14.dp),
            content = content
        )
    }
}

@Composable
fun QuantumStatusPill(
    text: String,
    color: Color,
    backgroundColor: Color,
    modifier: Modifier = Modifier
) {
    Row(
        modifier = modifier
            .clip(RoundedCornerShape(50))
            .background(backgroundColor)
            .border(1.dp, color.copy(alpha = 0.5f), RoundedCornerShape(50))
            .padding(horizontal = 8.dp, vertical = 4.dp),
        verticalAlignment = Alignment.CenterVertically
    ) {
        Box(
            modifier = Modifier
                .size(6.dp)
                .clip(CircleShape)
                .background(color)
        )
        Spacer(Modifier.width(5.dp))
        Text(
            text = text,
            style = MaterialTheme.typography.labelSmall,
            color = color,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis
        )
    }
}

@Composable
fun MetricTile(
    label: String,
    value: String,
    valueColor: Color = MaterialTheme.colorScheme.onSurface,
    modifier: Modifier = Modifier
) {
    Column(
        modifier = modifier
            .clip(MaterialTheme.shapes.small)
            .background(QuantumSurfaceElevated)
            .border(1.dp, QuantumGlassBorder.copy(alpha = 0.45f), MaterialTheme.shapes.small)
            .padding(horizontal = 10.dp, vertical = 8.dp)
    ) {
        Text(
            text = label,
            style = MaterialTheme.typography.labelSmall,
            color = QuantumTextMuted,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis
        )
        Spacer(Modifier.height(3.dp))
        Text(
            text = value,
            style = MaterialTheme.typography.labelLarge,
            color = valueColor,
            fontWeight = FontWeight.Bold,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis
        )
    }
}

@Composable
fun QuantumTopHeader(
    tradingMode: TradingMode,
    feedHealth: DataFeedHealth,
    brokerAccount: BrokerAccountInfo,
    unreadAlertsCount: Int,
    emergencyStopActive: Boolean,
    onEmergencyStopClick: () -> Unit,
    onAlertsClick: () -> Unit
) {
    var clockStr by remember { mutableStateOf("") }
    LaunchedEffect(Unit) {
        val fmt = SimpleDateFormat("HH:mm:ss 'UTC'", Locale.US).apply {
            timeZone = TimeZone.getTimeZone("UTC")
        }
        while (true) {
            clockStr = fmt.format(Date())
            delay(1000L)
        }
    }

    val modeColor = when (tradingMode) {
        TradingMode.ANALYSIS -> QuantumCyan
        TradingMode.DEMO -> QuantumAmber
        TradingMode.LIVE -> QuantumBullish
    }
    val modeBg = when (tradingMode) {
        TradingMode.ANALYSIS -> QuantumSurfaceElevated
        TradingMode.DEMO -> QuantumAmberBg
        TradingMode.LIVE -> QuantumBullishBg
    }

    val feedColor = when (feedHealth.state) {
        FeedConnectionState.CONNECTED -> QuantumBullish
        FeedConnectionState.FAILOVER_ACTIVE, FeedConnectionState.CONNECTING, FeedConnectionState.RECONNECTING -> QuantumAmber
        FeedConnectionState.ERROR, FeedConnectionState.DISCONNECTED -> QuantumBearish
    }

    Surface(
        modifier = Modifier.fillMaxWidth(),
        color = QuantumObsidian.copy(alpha = 0.96f),
        border = BorderStroke(1.dp, QuantumGlassBorder.copy(alpha = 0.5f))
    ) {
        Column(modifier = Modifier.padding(horizontal = 12.dp, vertical = 8.dp)) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween
            ) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Box(
                        modifier = Modifier
                            .size(30.dp)
                            .clip(RoundedCornerShape(8.dp))
                            .background(
                                Brush.linearGradient(listOf(QuantumCyan, QuantumBullish))
                            ),
                        contentAlignment = Alignment.Center
                    ) {
                        Icon(
                            imageVector = Icons.Default.Bolt,
                            contentDescription = "Quantum AI Logo",
                            tint = QuantumObsidian,
                            modifier = Modifier.size(18.dp)
                        )
                    }
                    Spacer(Modifier.width(8.dp))
                    Column {
                        Text(
                            text = "QUANTUM AI",
                            style = MaterialTheme.typography.titleMedium,
                            fontWeight = FontWeight.Bold,
                            color = MaterialTheme.colorScheme.onBackground
                        )
                        Text(
                            text = clockStr,
                            style = MaterialTheme.typography.labelSmall,
                            color = QuantumTextSecondary
                        )
                    }
                }

                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(6.dp)
                ) {
                    QuantumStatusPill(
                        text = tradingMode.label,
                        color = modeColor,
                        backgroundColor = modeBg,
                        modifier = Modifier.testTag("mode_indicator_pill")
                    )

                    IconButton(
                        onClick = onAlertsClick,
                        modifier = Modifier.size(48.dp).testTag("header_alerts_button")
                    ) {
                        BadgedBox(
                            badge = {
                                if (unreadAlertsCount > 0) {
                                    Badge(containerColor = QuantumBearish) {
                                        Text(unreadAlertsCount.toString())
                                    }
                                }
                            }
                        ) {
                            Icon(
                                imageVector = Icons.Default.Notifications,
                                contentDescription = "Terminal Notifications",
                                tint = QuantumCyan
                            )
                        }
                    }

                    IconButton(
                        onClick = onEmergencyStopClick,
                        modifier = Modifier
                            .size(48.dp)
                            .clip(CircleShape)
                            .background(if (emergencyStopActive) QuantumBearish else QuantumBearishBg)
                            .testTag("emergency_stop_button")
                    ) {
                        Icon(
                            imageVector = Icons.Default.Shield,
                            contentDescription = "Emergency Stop",
                            tint = if (emergencyStopActive) Color.White else QuantumBearish
                        )
                    }
                }
            }

            Spacer(Modifier.height(6.dp))
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(6.dp),
                verticalAlignment = Alignment.CenterVertically
            ) {
                QuantumStatusPill(
                    text = "${feedHealth.activeProvider} (${feedHealth.latencyMs}ms)",
                    color = feedColor,
                    backgroundColor = QuantumSurfaceElevated,
                    modifier = Modifier.weight(1f)
                )
                QuantumStatusPill(
                    text = if (brokerAccount.connected) "Broker: ${brokerAccount.accountLogin}" else "Broker: Offline",
                    color = if (brokerAccount.connected) QuantumBullish else QuantumTextMuted,
                    backgroundColor = QuantumSurfaceElevated,
                    modifier = Modifier.weight(1f)
                )
            }
        }
    }
}

@Composable
fun LiveModeConfirmationDialog(
    onConfirm: () -> Unit,
    onDismiss: () -> Unit
) {
    AlertDialog(
        onDismissRequest = onDismiss,
        containerColor = QuantumSurface,
        icon = {
            Icon(
                imageVector = Icons.Default.Warning,
                contentDescription = "Live Mode Warning",
                tint = QuantumBearish,
                modifier = Modifier.size(32.dp)
            )
        },
        title = {
            Text(
                "Activate LIVE Trading Mode?",
                style = MaterialTheme.typography.titleLarge,
                color = QuantumBearish
            )
        },
        text = {
            Text(
                "LIVE MODE submits real orders to your connected MT5 / Broker Gateway using actual capital. " +
                    "Independent Risk Management limits remain strictly enforced. Confirm that your gateway credentials and risk limits are verified.",
                style = MaterialTheme.typography.bodyMedium,
                color = QuantumTextSecondary
            )
        },
        confirmButton = {
            Button(
                onClick = onConfirm,
                colors = ButtonDefaults.buttonColors(containerColor = QuantumBearish),
                modifier = Modifier.testTag("confirm_live_mode_button")
            ) {
                Text("Enable LIVE MODE")
            }
        },
        dismissButton = {
            OutlinedButton(onClick = onDismiss) {
                Text("Cancel")
            }
        }
    )
}

fun formatPrice(price: Double, decimals: Int): String =
    String.format(Locale.US, "%.${decimals}f", price)

fun formatCurrency(amount: Double, currency: String = "USD"): String =
    String.format(Locale.US, "%s %,.2f", if (currency == "USD") "$" else currency, amount)
