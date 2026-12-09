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
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Slider
import androidx.compose.material3.Tab
import androidx.compose.material3.TabRow
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import com.example.data.firebase.JournalEntryDoc
import com.example.data.firebase.TerminalNotificationDoc
import com.example.domain.model.MarketSymbol
import com.example.ui.components.QuantumGlassCard
import com.example.ui.theme.QuantumAmber
import com.example.ui.theme.QuantumBearish
import com.example.ui.theme.QuantumBullish
import com.example.ui.theme.QuantumCyan
import com.example.ui.theme.QuantumGlassBorder
import com.example.ui.theme.QuantumObsidian
import com.example.ui.theme.QuantumSurfaceElevated
import com.example.ui.theme.QuantumTextMuted
import com.example.ui.theme.QuantumTextSecondary
import kotlin.math.roundToLong

@Composable
fun JournalAlertsScreen(
    symbol: MarketSymbol,
    journalEntries: List<JournalEntryDoc>,
    notifications: List<TerminalNotificationDoc>,
    telegramConfigured: Boolean,
    userEmail: String,
    userDisplayName: String,
    onAddJournal: (String, String, String, String, Long, String, String) -> Unit,
    onDeleteJournal: (String) -> Unit,
    onAcknowledgeNotif: (String) -> Unit,
    onSaveTelegram: (String, String) -> Unit,
    onTestTelegram: () -> Unit,
    onSignOut: () -> Unit
) {
    var selectedTab by remember { mutableIntStateOf(0) }

    Column(modifier = Modifier.fillMaxSize()) {
        TabRow(
            selectedTabIndex = selectedTab,
            containerColor = QuantumObsidian,
            contentColor = QuantumCyan
        ) {
            Tab(selected = selectedTab == 0, onClick = { selectedTab = 0 }, text = { Text("Journal") })
            Tab(selected = selectedTab == 1, onClick = { selectedTab = 1 }, text = { Text("Alerts (${notifications.count { !it.acknowledged }})") })
            Tab(selected = selectedTab == 2, onClick = { selectedTab = 2 }, text = { Text("Security") })
        }

        when (selectedTab) {
            0 -> JournalTab(symbol, journalEntries, onAddJournal, onDeleteJournal)
            1 -> AlertsTab(notifications, telegramConfigured, onAcknowledgeNotif, onSaveTelegram, onTestTelegram)
            else -> SecurityAccountTab(userEmail, userDisplayName, onSignOut)
        }
    }
}

@Composable
private fun JournalTab(
    symbol: MarketSymbol,
    entries: List<JournalEntryDoc>,
    onAdd: (String, String, String, String, Long, String, String) -> Unit,
    onDelete: (String) -> Unit
) {
    var setupTag by remember { mutableStateOf("EMA_SLOPE_ATR") }
    var regime by remember { mutableStateOf("TRENDING_BULL") }
    var ticket by remember { mutableStateOf("") }
    var notes by remember { mutableStateOf("") }
    var lessons by remember { mutableStateOf("") }
    var discipline by remember { mutableFloatStateOf(4f) }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(12.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        QuantumGlassCard {
            Text("NEW TRADING JOURNAL ENTRY (${symbol.symbol})", style = MaterialTheme.typography.titleMedium, color = QuantumCyan)
            Spacer(Modifier.height(8.dp))
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(
                    value = setupTag,
                    onValueChange = { setupTag = it },
                    label = { Text("Setup Tag") },
                    modifier = Modifier.weight(1f)
                )
                OutlinedTextField(
                    value = ticket,
                    onValueChange = { ticket = it },
                    label = { Text("Ticket (opt)") },
                    modifier = Modifier.weight(1f)
                )
            }
            Spacer(Modifier.height(6.dp))
            OutlinedTextField(
                value = regime,
                onValueChange = { regime = it },
                label = { Text("Market Regime") },
                modifier = Modifier.fillMaxWidth()
            )
            Spacer(Modifier.height(6.dp))
            Text("Execution Discipline Rating: ${discipline.roundToLong()} / 5", style = MaterialTheme.typography.labelMedium)
            Slider(value = discipline, onValueChange = { discipline = it }, valueRange = 1f..5f, steps = 3)
            OutlinedTextField(
                value = notes,
                onValueChange = { notes = it },
                label = { Text("Trade Thesis & Execution Notes") },
                minLines = 2,
                modifier = Modifier.fillMaxWidth().testTag("journal_notes_input")
            )
            Spacer(Modifier.height(6.dp))
            OutlinedTextField(
                value = lessons,
                onValueChange = { lessons = it },
                label = { Text("Post-Trade Lessons Learned") },
                modifier = Modifier.fillMaxWidth()
            )
            Spacer(Modifier.height(10.dp))
            Button(
                onClick = {
                    if (notes.isNotBlank()) {
                        onAdd(symbol.symbol, ticket, setupTag, regime, discipline.roundToLong(), notes, lessons)
                        notes = ""
                        lessons = ""
                        ticket = ""
                    }
                },
                colors = ButtonDefaults.buttonColors(containerColor = QuantumCyan, contentColor = QuantumObsidian),
                modifier = Modifier.fillMaxWidth().testTag("save_journal_button")
            ) {
                Text("Save Journal Entry", fontWeight = FontWeight.Bold)
            }
        }

        QuantumGlassCard {
            Text("CLOUD JOURNAL HISTORY (${entries.size})", style = MaterialTheme.typography.titleMedium)
            Spacer(Modifier.height(8.dp))
            if (entries.isEmpty()) {
                Text("No journal entries yet.", color = QuantumTextMuted)
            } else {
                entries.forEach { entry ->
                    Column(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(vertical = 4.dp)
                            .clip(RoundedCornerShape(10.dp))
                            .background(QuantumSurfaceElevated)
                            .border(1.dp, QuantumGlassBorder, RoundedCornerShape(10.dp))
                            .padding(10.dp)
                    ) {
                        Row(
                            Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Text("${entry.symbol} • ${entry.setupTag} (${entry.emotionRating}/5)", style = MaterialTheme.typography.labelLarge, color = QuantumCyan)
                            IconButton(onClick = { onDelete(entry.id) }) {
                                Icon(Icons.Default.Delete, contentDescription = "Delete Journal", tint = QuantumBearish)
                            }
                        }
                        Text(entry.notes, style = MaterialTheme.typography.bodyMedium)
                        if (entry.lessonsLearned.isNotBlank()) {
                            Text("Lesson: ${entry.lessonsLearned}", style = MaterialTheme.typography.labelSmall, color = QuantumAmber)
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun AlertsTab(
    notifications: List<TerminalNotificationDoc>,
    telegramConfigured: Boolean,
    onAcknowledge: (String) -> Unit,
    onSaveTelegram: (String, String) -> Unit,
    onTestTelegram: () -> Unit
) {
    var botToken by remember { mutableStateOf("") }
    var chatId by remember { mutableStateOf("") }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(12.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        QuantumGlassCard {
            Text("TELEGRAM BOT ALERT BRIDGE (OPTIONAL)", style = MaterialTheme.typography.titleMedium, color = QuantumCyan)
            Text(
                if (telegramConfigured) "Encrypted Telegram credentials active in KeyStore." else "Enter Bot Token & Chat ID to forward risk & execution alerts.",
                style = MaterialTheme.typography.labelSmall,
                color = QuantumTextMuted
            )
            Spacer(Modifier.height(8.dp))
            OutlinedTextField(
                value = botToken,
                onValueChange = { botToken = it },
                label = { Text("Telegram Bot Token") },
                visualTransformation = PasswordVisualTransformation(),
                singleLine = true,
                modifier = Modifier.fillMaxWidth()
            )
            Spacer(Modifier.height(6.dp))
            OutlinedTextField(
                value = chatId,
                onValueChange = { chatId = it },
                label = { Text("Telegram Chat ID") },
                singleLine = true,
                modifier = Modifier.fillMaxWidth()
            )
            Spacer(Modifier.height(8.dp))
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Button(
                    onClick = { onSaveTelegram(botToken, chatId) },
                    modifier = Modifier.weight(1f)
                ) { Text("Save Vault") }
                OutlinedButton(
                    onClick = onTestTelegram,
                    modifier = Modifier.weight(1f)
                ) { Text("Test Alert") }
            }
        }

        QuantumGlassCard {
            Text("TERMINAL NOTIFICATIONS", style = MaterialTheme.typography.titleMedium)
            Spacer(Modifier.height(8.dp))
            if (notifications.isEmpty()) {
                Text("No alerts logged.", color = QuantumTextMuted)
            } else {
                notifications.forEach { n ->
                    val sevCol = when (n.severity) {
                        "CRITICAL" -> QuantumBearish
                        "WARNING" -> QuantumAmber
                        else -> QuantumBullish
                    }
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(vertical = 4.dp)
                            .clip(RoundedCornerShape(8.dp))
                            .background(QuantumSurfaceElevated)
                            .padding(10.dp),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text("[${n.category}] ${n.title}", style = MaterialTheme.typography.labelLarge, color = sevCol)
                            Text(n.message, style = MaterialTheme.typography.bodyMedium, color = QuantumTextSecondary)
                        }
                        if (!n.acknowledged) {
                            IconButton(onClick = { onAcknowledge(n.id) }) {
                                Icon(Icons.Default.Check, contentDescription = "Acknowledge Alert", tint = QuantumCyan)
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun SecurityAccountTab(
    userEmail: String,
    userDisplayName: String,
    onSignOut: () -> Unit
) {
    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(12.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        QuantumGlassCard {
            Text("TRADER IDENTITY & SECURITY", style = MaterialTheme.typography.titleMedium, color = QuantumCyan)
            Spacer(Modifier.height(8.dp))
            Text("Operator: $userDisplayName", style = MaterialTheme.typography.bodyLarge)
            Text("Email: $userEmail", style = MaterialTheme.typography.bodyMedium, color = QuantumTextSecondary)
            Text("RBAC Role: TRADER (Zero-Trust Scoped)", style = MaterialTheme.typography.labelMedium, color = QuantumBullish)
            Spacer(Modifier.height(10.dp))
            Text(
                "• Broker API tokens & Telegram secrets are encrypted via Android KeyStore AES-256-GCM.\n" +
                    "• Firestore security rules enforce strict owner-only access and server timestamps.\n" +
                    "• Firebase AI Logic is attested via App Check without embedded API keys.",
                style = MaterialTheme.typography.bodyMedium,
                color = QuantumTextSecondary
            )
            Spacer(Modifier.height(14.dp))
            Button(
                onClick = onSignOut,
                colors = ButtonDefaults.buttonColors(containerColor = QuantumBearish),
                modifier = Modifier.fillMaxWidth().testTag("sign_out_button")
            ) {
                Text("Sign Out", fontWeight = FontWeight.Bold)
            }
        }
    }
}
