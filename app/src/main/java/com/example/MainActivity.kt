package com.example

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.BackHandler
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.AccountBalanceWallet
import androidx.compose.material.icons.filled.Analytics
import androidx.compose.material.icons.filled.Book
import androidx.compose.material.icons.filled.CandlestickChart
import androidx.compose.material.icons.filled.Psychology
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.NavigationRail
import androidx.compose.material3.NavigationRailItem
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.unit.dp
import androidx.credentials.CredentialManager
import androidx.lifecycle.ViewModelProvider.AndroidViewModelFactory.Companion.APPLICATION_KEY
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import com.example.data.ai.GeminiMarketAnalyst
import com.example.data.auth.attemptAutoSignIn
import com.example.data.auth.signOutUser
import com.example.data.firebase.QuantumFirestoreRepository
import com.example.data.firebase.configureAppCheck
import com.example.data.notifications.TelegramNotifier
import com.example.data.security.CredentialVault
import com.example.ui.TerminalViewModel
import com.example.ui.components.QuantumTopHeader
import com.example.ui.screens.AiAnalysisScreen
import com.example.ui.screens.AnalyticsBacktestScreen
import com.example.ui.screens.AuthScreen
import com.example.ui.screens.JournalAlertsScreen
import com.example.ui.screens.PortfolioRiskScreen
import com.example.ui.screens.TerminalScreen
import com.example.ui.theme.QuantumCyan
import com.example.ui.theme.QuantumObsidian
import com.example.ui.theme.QuantumSurface
import com.example.ui.theme.QuantumTheme
import com.google.firebase.Firebase
import com.google.firebase.auth.FirebaseAuth
import com.google.firebase.auth.auth
import com.google.firebase.firestore.FirebaseFirestore

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        // STEP 1: Configure Firebase App Check with launch intent before any UI or ViewModels
        configureAppCheck(this, intent)

        enableEdgeToEdge()
        setContent {
            QuantumTheme {
                QuantumAppRoot()
            }
        }
    }
}

@Composable
fun QuantumAppRoot() {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val credentialManager = remember { CredentialManager.create(context) }
    var currentUser by remember { mutableStateOf(Firebase.auth.currentUser) }

    DisposableEffect(Unit) {
        val listener = FirebaseAuth.AuthStateListener { auth ->
            currentUser = auth.currentUser
        }
        Firebase.auth.addAuthStateListener(listener)
        onDispose { Firebase.auth.removeAuthStateListener(listener) }
    }

    LaunchedEffect(Unit) {
        if (currentUser == null) {
            attemptAutoSignIn(
                context = context,
                credentialManager = credentialManager,
                onAuthSuccess = { currentUser = Firebase.auth.currentUser },
                onUnauthenticated = {},
                scope = scope
            )
        }
    }

    val user = currentUser
    if (user == null) {
        AuthScreen(onAuthSuccess = { currentUser = Firebase.auth.currentUser })
    } else {
        key(user.uid) {
            QuantumAuthenticatedShell(
                currentUserId = user.uid,
                userDisplayName = user.displayName ?: "Quantum Trader",
                userEmail = user.email ?: "",
                onSignOut = {
                    signOutUser(credentialManager, scope) {
                        currentUser = null
                    }
                }
            )
        }
    }
}

private enum class TerminalTab(val label: String, val icon: ImageVector) {
    TERMINAL("Terminal", Icons.Default.CandlestickChart),
    AI_QUANT("AI Quant", Icons.Default.Psychology),
    PORTFOLIO("Risk", Icons.Default.AccountBalanceWallet),
    ANALYTICS("Analytics", Icons.Default.Analytics),
    JOURNAL("Journal", Icons.Default.Book)
}

@Composable
fun QuantumAuthenticatedShell(
    currentUserId: String,
    userDisplayName: String,
    userEmail: String,
    onSignOut: () -> Unit
) {
    val viewModel: TerminalViewModel = viewModel(
        key = currentUserId,
        factory = viewModelFactory {
            initializer {
                val app = checkNotNull(this[APPLICATION_KEY])
                val dbId = app.getString(R.string.firestore_database_id)
                val db = FirebaseFirestore.getInstance(dbId)
                val vault = CredentialVault(app)
                TerminalViewModel(
                    repository = QuantumFirestoreRepository(db),
                    vault = vault,
                    geminiAnalyst = GeminiMarketAnalyst(),
                    telegramNotifier = TelegramNotifier(vault),
                    currentUserId = currentUserId,
                    userDisplayName = userDisplayName,
                    userEmail = userEmail
                )
            }
        }
    )

    val selectedSymbol by viewModel.selectedSymbol.collectAsStateWithLifecycle()
    val selectedTimeframe by viewModel.selectedTimeframe.collectAsStateWithLifecycle()
    val tick by viewModel.currentTick.collectAsStateWithLifecycle()
    val candles by viewModel.candles.collectAsStateWithLifecycle()
    val feedHealth by viewModel.feedHealth.collectAsStateWithLifecycle()
    val indicators by viewModel.indicators.collectAsStateWithLifecycle()
    val mtfSummary by viewModel.mtfSummary.collectAsStateWithLifecycle()
    val mtfLoading by viewModel.mtfLoading.collectAsStateWithLifecycle()
    val quantumSignal by viewModel.quantumSignal.collectAsStateWithLifecycle()
    val aiState by viewModel.aiState.collectAsStateWithLifecycle()
    val chartConfig by viewModel.chartConfig.collectAsStateWithLifecycle()
    val tradingMode by viewModel.tradingMode.collectAsStateWithLifecycle()
    val brokerAccount by viewModel.brokerAccount.collectAsStateWithLifecycle()
    val openPositions by viewModel.openPositions.collectAsStateWithLifecycle()
    val pendingOrders by viewModel.pendingOrders.collectAsStateWithLifecycle()
    val riskSettings by viewModel.riskSettings.collectAsStateWithLifecycle()
    val riskAuditEvents by viewModel.riskAuditEvents.collectAsStateWithLifecycle()
    val tradeLogs by viewModel.tradeLogs.collectAsStateWithLifecycle()
    val portfolioMetrics by viewModel.portfolioMetrics.collectAsStateWithLifecycle()
    val journalEntries by viewModel.journalEntries.collectAsStateWithLifecycle()
    val notifications by viewModel.notifications.collectAsStateWithLifecycle()
    val backtestReport by viewModel.backtestReport.collectAsStateWithLifecycle()
    val backtestLoading by viewModel.backtestLoading.collectAsStateWithLifecycle()
    val savedBacktests by viewModel.backtestRuns.collectAsStateWithLifecycle()
    val useMt5Gateway by viewModel.useMt5Gateway.collectAsStateWithLifecycle()
    val statusBanner by viewModel.statusBanner.collectAsStateWithLifecycle()

    var currentTab by remember { mutableIntStateOf(0) }
    val snackbarHostState = remember { SnackbarHostState() }

    LaunchedEffect(statusBanner) {
        val msg = statusBanner
        if (!msg.isNullOrBlank()) {
            snackbarHostState.showSnackbar(msg)
            viewModel.clearStatusBanner()
        }
    }

    if (currentTab != 0) {
        BackHandler { currentTab = 0 }
    }

    val unreadAlerts = notifications.count { !it.acknowledged }

    BoxWithConstraints(
        modifier = Modifier
            .fillMaxSize()
            .background(QuantumObsidian)
    ) {
        val isWideScreen = maxWidth >= 720.dp

        Scaffold(
            containerColor = QuantumObsidian,
            snackbarHost = { SnackbarHost(snackbarHostState) },
            contentWindowInsets = WindowInsets.safeDrawing,
            bottomBar = {
                if (!isWideScreen) {
                    NavigationBar(
                        containerColor = QuantumSurface,
                        windowInsets = WindowInsets.navigationBars
                    ) {
                        TerminalTab.entries.forEachIndexed { index, tab ->
                            NavigationBarItem(
                                selected = currentTab == index,
                                onClick = { currentTab = index },
                                icon = {
                                    Icon(
                                        imageVector = tab.icon,
                                        contentDescription = tab.label,
                                        tint = if (currentTab == index) QuantumCyan else MaterialTheme.colorScheme.onSurfaceVariant
                                    )
                                },
                                label = {
                                    Text(
                                        tab.label,
                                        style = MaterialTheme.typography.labelSmall,
                                        maxLines = 1
                                    )
                                },
                                modifier = Modifier.testTag("nav_tab_${tab.name}")
                            )
                        }
                    }
                }
            }
        ) { innerPadding ->
            Row(
                modifier = Modifier
                    .fillMaxSize()
                    .padding(innerPadding)
            ) {
                if (isWideScreen) {
                    NavigationRail(
                        containerColor = QuantumSurface,
                        modifier = Modifier.fillMaxHeight()
                    ) {
                        TerminalTab.entries.forEachIndexed { index, tab ->
                            NavigationRailItem(
                                selected = currentTab == index,
                                onClick = { currentTab = index },
                                icon = { Icon(tab.icon, contentDescription = tab.label) },
                                label = { Text(tab.label) }
                            )
                        }
                    }
                }

                Column(modifier = Modifier.weight(1f).fillMaxHeight()) {
                    QuantumTopHeader(
                        tradingMode = tradingMode,
                        feedHealth = feedHealth,
                        brokerAccount = brokerAccount,
                        unreadAlertsCount = unreadAlerts,
                        emergencyStopActive = riskSettings.emergencyStopActive,
                        onEmergencyStopClick = { viewModel.triggerEmergencyStop() },
                        onAlertsClick = { currentTab = TerminalTab.JOURNAL.ordinal }
                    )

                    Box(modifier = Modifier.weight(1f).fillMaxWidth()) {
                        when (TerminalTab.entries[currentTab]) {
                            TerminalTab.TERMINAL -> TerminalScreen(
                                selectedSymbol = selectedSymbol,
                                selectedTimeframe = selectedTimeframe,
                                tick = tick,
                                candles = candles,
                                indicators = indicators,
                                signal = quantumSignal,
                                openPositions = openPositions,
                                chartConfig = chartConfig,
                                tradingMode = tradingMode,
                                riskSettings = riskSettings,
                                onSelectSymbol = viewModel::selectSymbol,
                                onSelectTimeframe = viewModel::selectTimeframe,
                                onUpdateChartConfig = viewModel::updateChartConfig,
                                onSelectMode = viewModel::setTradingMode,
                                onSubmitOrder = viewModel::submitOrder,
                                onToggleAutoTrading = { enabled ->
                                    viewModel.saveRiskSettings(riskSettings.copy(autoTradingEnabled = enabled))
                                },
                                calculateRecommendedVolume = viewModel::calculateRecommendedVolumeForUi
                            )

                            TerminalTab.AI_QUANT -> AiAnalysisScreen(
                                symbol = selectedSymbol,
                                signal = quantumSignal,
                                indicators = indicators,
                                mtfSummary = mtfSummary,
                                mtfLoading = mtfLoading,
                                aiState = aiState,
                                onRefreshMtf = viewModel::refreshMultiTimeframeAnalysis,
                                onRequestGeminiAnalysis = viewModel::requestGeminiCommentary
                            )

                            TerminalTab.PORTFOLIO -> PortfolioRiskScreen(
                                brokerAccount = brokerAccount,
                                openPositions = openPositions,
                                pendingOrders = pendingOrders,
                                riskSettings = riskSettings,
                                riskAuditEvents = riskAuditEvents,
                                useMt5Gateway = useMt5Gateway,
                                hasSavedBrokerToken = viewModel.hasSavedBrokerToken(),
                                onConnectBroker = viewModel::connectBroker,
                                onDisconnectBroker = viewModel::disconnectBroker,
                                onClosePosition = viewModel::closePosition,
                                onModifySlTp = viewModel::modifyPositionSlTp,
                                onCloseAll = viewModel::closeAllPositions,
                                onSaveRiskSettings = viewModel::saveRiskSettings,
                                onReleaseEmergencyStop = viewModel::releaseEmergencyStop
                            )

                            TerminalTab.ANALYTICS -> AnalyticsBacktestScreen(
                                symbol = selectedSymbol,
                                metrics = portfolioMetrics,
                                tradeLogs = tradeLogs,
                                backtestReport = backtestReport,
                                backtestLoading = backtestLoading,
                                savedBacktests = savedBacktests,
                                onRunBacktest = viewModel::runBacktest
                            )

                            TerminalTab.JOURNAL -> JournalAlertsScreen(
                                symbol = selectedSymbol,
                                journalEntries = journalEntries,
                                notifications = notifications,
                                telegramConfigured = viewModel.isTelegramConfigured(),
                                userEmail = userEmail,
                                userDisplayName = userDisplayName,
                                onAddJournal = viewModel::addJournalEntry,
                                onDeleteJournal = viewModel::deleteJournalEntry,
                                onAcknowledgeNotif = viewModel::acknowledgeNotification,
                                onSaveTelegram = viewModel::saveTelegramConfig,
                                onTestTelegram = viewModel::testTelegramAlert,
                                onSignOut = onSignOut
                            )
                        }
                    }
                }
            }
        }
    }
}
