package com.example.ui

import android.util.Log
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.example.data.ai.GeminiCommentary
import com.example.data.ai.GeminiMarketAnalyst
import com.example.data.broker.BrokerAdapter
import com.example.data.broker.DemoPaperBrokerAdapter
import com.example.data.broker.Mt5GatewayBrokerAdapter
import com.example.data.firebase.BacktestRunDoc
import com.example.data.firebase.BrokerProfileDoc
import com.example.data.firebase.JournalEntryDoc
import com.example.data.firebase.QuantumFirestoreRepository
import com.example.data.firebase.RiskSettingsDoc
import com.example.data.firebase.TerminalNotificationDoc
import com.example.data.firebase.TradeLogDoc
import com.example.data.market.MarketDataManager
import com.example.data.notifications.TelegramNotifier
import com.example.data.security.CredentialVault
import com.example.domain.backtest.BacktestConfig
import com.example.domain.backtest.BacktestEngine
import com.example.domain.backtest.BacktestReport
import com.example.domain.backtest.BacktestStrategy
import com.example.domain.model.BrokerAccountInfo
import com.example.domain.model.Candle
import com.example.domain.model.DataFeedHealth
import com.example.domain.model.ExecutionSource
import com.example.domain.model.MarketSymbol
import com.example.domain.model.MarketTick
import com.example.domain.model.OpenPosition
import com.example.domain.model.OrderExecutionResult
import com.example.domain.model.OrderRequest
import com.example.domain.model.OrderSide
import com.example.domain.model.OrderType
import com.example.domain.model.PendingOrder
import com.example.domain.model.RiskAuditEvent
import com.example.domain.model.Timeframe
import com.example.domain.model.TradingMode
import com.example.domain.quant.HybridAiEngine
import com.example.domain.quant.IndicatorBundle
import com.example.domain.quant.MultiTimeframeSummary
import com.example.domain.quant.QuantumSignal
import com.example.domain.quant.SignalAction
import com.example.domain.quant.TechnicalIndicators
import com.example.domain.risk.RiskManager
import com.google.firebase.firestore.FirebaseFirestoreException
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.catch
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch

sealed interface AiUiState {
    data object Idle : AiUiState
    data object Loading : AiUiState
    data class Success(val commentary: GeminiCommentary) : AiUiState
    data class Error(val message: String) : AiUiState
}

enum class ChartType(val label: String) {
    CANDLESTICK("Candles"),
    LINE("Line"),
    BAR("OHLC Bar")
}

enum class OscillatorPane(val label: String) {
    EMA_SLOPE("EMA Slope + ATR"),
    RSI("RSI (14)"),
    MACD("MACD"),
    ADX("ADX (14)"),
    STOCHASTIC("Stochastic")
}

data class ChartOverlayConfig(
    val chartType: ChartType = ChartType.CANDLESTICK,
    val showEma9And21: Boolean = true,
    val showEma50: Boolean = false,
    val showSma20: Boolean = false,
    val showBollinger: Boolean = false,
    val showParabolicSar: Boolean = false,
    val showVwap: Boolean = true,
    val showIchimoku: Boolean = false,
    val showVolume: Boolean = true,
    val showSignals: Boolean = true,
    val oscillator: OscillatorPane = OscillatorPane.EMA_SLOPE
)

data class PortfolioMetrics(
    val totalTrades: Int = 0,
    val winningTrades: Int = 0,
    val losingTrades: Int = 0,
    val winRatePct: Double = 0.0,
    val profitFactor: Double = 0.0,
    val averageWin: Double = 0.0,
    val averageLoss: Double = 0.0,
    val maxDrawdownPct: Double = 0.0,
    val recoveryFactor: Double = 0.0,
    val expectedPayoff: Double = 0.0,
    val netRealizedPnL: Double = 0.0,
    val equityCurve: List<Double> = listOf(0.0),
    val symbolBreakdown: Map<String, Double> = emptyMap(),
    val sessionBreakdown: Map<String, Double> = emptyMap()
)

class TerminalViewModel(
    private val repository: QuantumFirestoreRepository,
    private val vault: CredentialVault,
    private val geminiAnalyst: GeminiMarketAnalyst,
    private val telegramNotifier: TelegramNotifier,
    val currentUserId: String,
    userDisplayName: String,
    userEmail: String
) : ViewModel() {

    private val marketManager = MarketDataManager(viewModelScope)
    private val demoBroker = DemoPaperBrokerAdapter()
    private val mt5Broker = Mt5GatewayBrokerAdapter()

    private var activeBroker: BrokerAdapter = demoBroker
    private val liveTicksCache = mutableMapOf<String, MarketTick>()

    private val _selectedSymbol = MutableStateFlow(MarketSymbol.DEFAULT_SYMBOLS.first())
    val selectedSymbol: StateFlow<MarketSymbol> = _selectedSymbol.asStateFlow()

    private val _selectedTimeframe = MutableStateFlow(Timeframe.M15)
    val selectedTimeframe: StateFlow<Timeframe> = _selectedTimeframe.asStateFlow()

    private val _tradingMode = MutableStateFlow(TradingMode.ANALYSIS)
    val tradingMode: StateFlow<TradingMode> = _tradingMode.asStateFlow()

    private val _chartConfig = MutableStateFlow(ChartOverlayConfig())
    val chartConfig: StateFlow<ChartOverlayConfig> = _chartConfig.asStateFlow()

    val currentTick: StateFlow<MarketTick?> = marketManager.currentTick
    val candles: StateFlow<List<Candle>> = marketManager.candles
    val feedHealth: StateFlow<DataFeedHealth> = marketManager.health

    private val _indicators = MutableStateFlow<IndicatorBundle?>(null)
    val indicators: StateFlow<IndicatorBundle?> = _indicators.asStateFlow()

    private val _mtfSummary = MutableStateFlow<MultiTimeframeSummary?>(null)
    val mtfSummary: StateFlow<MultiTimeframeSummary?> = _mtfSummary.asStateFlow()

    private val _quantumSignal = MutableStateFlow<QuantumSignal?>(null)
    val quantumSignal: StateFlow<QuantumSignal?> = _quantumSignal.asStateFlow()

    private val _aiState = MutableStateFlow<AiUiState>(AiUiState.Idle)
    val aiState: StateFlow<AiUiState> = _aiState.asStateFlow()

    private val _brokerAccount = MutableStateFlow(BrokerAccountInfo())
    val brokerAccount: StateFlow<BrokerAccountInfo> = _brokerAccount.asStateFlow()

    private val _openPositions = MutableStateFlow<List<OpenPosition>>(emptyList())
    val openPositions: StateFlow<List<OpenPosition>> = _openPositions.asStateFlow()

    private val _pendingOrders = MutableStateFlow<List<PendingOrder>>(emptyList())
    val pendingOrders: StateFlow<List<PendingOrder>> = _pendingOrders.asStateFlow()

    private val _riskAuditEvents = MutableStateFlow<List<RiskAuditEvent>>(emptyList())
    val riskAuditEvents: StateFlow<List<RiskAuditEvent>> = _riskAuditEvents.asStateFlow()

    private val _statusBanner = MutableStateFlow<String?>(null)
    val statusBanner: StateFlow<String?> = _statusBanner.asStateFlow()

    private val _backtestReport = MutableStateFlow<BacktestReport?>(null)
    val backtestReport: StateFlow<BacktestReport?> = _backtestReport.asStateFlow()

    private val _backtestLoading = MutableStateFlow(false)
    val backtestLoading: StateFlow<Boolean> = _backtestLoading.asStateFlow()

    private val _mtfLoading = MutableStateFlow(false)
    val mtfLoading: StateFlow<Boolean> = _mtfLoading.asStateFlow()

    private val _useMt5Gateway = MutableStateFlow(false)
    val useMt5Gateway: StateFlow<Boolean> = _useMt5Gateway.asStateFlow()

    // Firestore streams with Two-Tier CancellationException unwrapping
    val riskSettings: StateFlow<RiskSettingsDoc> = repository.observeRiskSettings(currentUserId)
        .catch { err ->
            unwrapFirestoreError(err, "risk settings")
            emit(RiskSettingsDoc(id = "default", userId = currentUserId))
        }
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000L), RiskSettingsDoc(id = "default", userId = currentUserId))

    val brokerProfiles: StateFlow<List<BrokerProfileDoc>> = repository.observeBrokerProfiles(currentUserId)
        .catch { err ->
            unwrapFirestoreError(err, "broker profiles")
            emit(emptyList())
        }
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000L), emptyList())

    val tradeLogs: StateFlow<List<TradeLogDoc>> = repository.observeTradeLogs(currentUserId)
        .catch { err ->
            unwrapFirestoreError(err, "trade logs")
            emit(emptyList())
        }
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000L), emptyList())

    val journalEntries: StateFlow<List<JournalEntryDoc>> = repository.observeJournalEntries(currentUserId)
        .catch { err ->
            unwrapFirestoreError(err, "journal entries")
            emit(emptyList())
        }
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000L), emptyList())

    val notifications: StateFlow<List<TerminalNotificationDoc>> = repository.observeNotifications(currentUserId)
        .catch { err ->
            unwrapFirestoreError(err, "notifications")
            emit(emptyList())
        }
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000L), emptyList())

    val backtestRuns: StateFlow<List<BacktestRunDoc>> = repository.observeBacktestRuns(currentUserId)
        .catch { err ->
            unwrapFirestoreError(err, "backtest runs")
            emit(emptyList())
        }
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000L), emptyList())

    val portfolioMetrics: StateFlow<PortfolioMetrics> = tradeLogs
        .map { computePortfolioMetrics(it) }
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000L), PortfolioMetrics())

    private var lastAutoTradeSignalTs = 0L

    init {
        viewModelScope.launch {
            repository.ensureTraderProfile(userDisplayName, userEmail)
                .onSuccess { profile ->
                    val restored = TradingMode.entries.firstOrNull { it.name == profile.activeMode }
                        ?: TradingMode.ANALYSIS
                    // Never auto-start in LIVE mode without fresh confirmation
                    _tradingMode.value = if (restored == TradingMode.LIVE) TradingMode.DEMO else restored
                }
            // Connect default Demo Paper engine in background (non-invasive until user switches to DEMO)
            demoBroker.connect(
                gatewayUrl = "",
                accountLogin = "DEMO-${currentUserId.take(6).uppercase()}",
                apiToken = "",
                mode = _tradingMode.value,
                initialDemoBalance = 25_000.0,
                leverage = 100,
                currency = "USD"
            )
        }

        // Mirror active broker flows
        viewModelScope.launch {
            combine(
                _useMt5Gateway,
                demoBroker.accountInfo,
                mt5Broker.accountInfo
            ) { useMt5, demoAcc, mt5Acc ->
                if (useMt5) mt5Acc else demoAcc
            }.collectLatest { _brokerAccount.value = it }
        }
        viewModelScope.launch {
            combine(
                _useMt5Gateway,
                demoBroker.openPositions,
                mt5Broker.openPositions
            ) { useMt5, demoPos, mt5Pos ->
                if (useMt5) mt5Pos else demoPos
            }.collectLatest { _openPositions.value = it }
        }
        viewModelScope.launch {
            combine(
                _useMt5Gateway,
                demoBroker.pendingOrders,
                mt5Broker.pendingOrders
            ) { useMt5, demoOrd, mt5Ord ->
                if (useMt5) mt5Ord else demoOrd
            }.collectLatest { _pendingOrders.value = it }
        }

        // Start live market stream
        marketManager.subscribe(_selectedSymbol.value, _selectedTimeframe.value)

        // React to live ticks -> update open positions SL/TP/Trailing Stop
        viewModelScope.launch {
            marketManager.currentTick.collectLatest { tick ->
                if (tick != null) {
                    liveTicksCache[tick.symbol] = tick
                    val closed = activeBroker.onLiveTick(tick, riskSettings.value.trailingStopEnabled)
                    for (trade in closed) {
                        repository.recordClosedTrade(currentUserId, trade)
                        dispatchAlert(
                            category = "EXECUTION",
                            severity = if (trade.realizedPnL >= 0) "INFO" else "WARNING",
                            title = "${trade.closeReason}: ${trade.symbol}",
                            message = "${trade.side} ${trade.volume} closed @ ${trade.exitPrice} (P/L: ${String.format("%.2f", trade.realizedPnL)})",
                            symbol = trade.symbol
                        )
                    }
                }
            }
        }

        // React to candle updates -> recompute quantitative indicators & fused signal
        viewModelScope.launch {
            combine(
                marketManager.candles,
                riskSettings,
                _mtfSummary
            ) { candleList, risk, mtf ->
                Triple(candleList, risk, mtf)
            }.collectLatest { (candleList, risk, mtf) ->
                if (candleList.isNotEmpty()) {
                    val bundle = TechnicalIndicators.computeAll(candleList)
                    _indicators.value = bundle
                    val signal = HybridAiEngine.generateFusedSignal(
                        symbol = _selectedSymbol.value.symbol,
                        timeframe = _selectedTimeframe.value,
                        candles = candleList,
                        bundle = bundle,
                        mtfSummary = mtf,
                        slAtrMult = risk.defaultStopLossAtrMult,
                        tpAtrMult = risk.defaultTakeProfitAtrMult
                    )
                    _quantumSignal.value = signal

                    // Auto-trading trigger (only when explicitly enabled AND not in ANALYSIS mode AND confidence >= 68%)
                    if (risk.autoTradingEnabled &&
                        !risk.emergencyStopActive &&
                        _tradingMode.value != TradingMode.ANALYSIS &&
                        signal.action != SignalAction.WAIT &&
                        signal.confidencePct >= 68.0 &&
                        candleList.last().openTimeMs != lastAutoTradeSignalTs
                    ) {
                        lastAutoTradeSignalTs = candleList.last().openTimeMs
                        val side = if (signal.action == SignalAction.BUY) OrderSide.BUY else OrderSide.SELL
                        val autoVol = RiskManager.calculateRecommendedVolume(
                            account = _brokerAccount.value,
                            entryPrice = signal.entryPrice,
                            stopLossPrice = signal.stopLoss,
                            settings = risk
                        )
                        submitOrder(
                            side = side,
                            orderType = OrderType.MARKET,
                            volume = autoVol,
                            limitPrice = null,
                            stopLoss = signal.stopLoss,
                            takeProfit = signal.takeProfit,
                            useTrailingStop = risk.trailingStopEnabled,
                            source = ExecutionSource.AUTO
                        )
                    }
                }
            }
        }

        refreshMultiTimeframeAnalysis()
    }

    fun selectSymbol(symbol: MarketSymbol) {
        if (_selectedSymbol.value.symbol == symbol.symbol) return
        _selectedSymbol.value = symbol
        _aiState.value = AiUiState.Idle
        _mtfSummary.value = null
        marketManager.subscribe(symbol, _selectedTimeframe.value)
        refreshMultiTimeframeAnalysis()
    }

    fun selectTimeframe(timeframe: Timeframe) {
        if (_selectedTimeframe.value == timeframe) return
        _selectedTimeframe.value = timeframe
        _aiState.value = AiUiState.Idle
        marketManager.subscribe(_selectedSymbol.value, timeframe)
    }

    fun updateChartConfig(transform: (ChartOverlayConfig) -> ChartOverlayConfig) {
        _chartConfig.value = transform(_chartConfig.value)
    }

    fun refreshMultiTimeframeAnalysis() {
        val sym = _selectedSymbol.value
        viewModelScope.launch {
            _mtfLoading.value = true
            try {
                val rows = coroutineScope {
                    Timeframe.MTF_CORE.map { tf ->
                        async {
                            val list = marketManager.fetchHistoricalCandlesForTimeframe(sym, tf, 90)
                            HybridAiEngine.evaluateTimeframeRow(tf, list)
                        }
                    }.awaitAll()
                }
                _mtfSummary.value = HybridAiEngine.summarizeMultiTimeframe(rows)
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                Log.w(TAG, "MTF fetch partial error: ${e.message}")
            } finally {
                _mtfLoading.value = false
            }
        }
    }

    fun requestGeminiCommentary() {
        val tick = currentTick.value
        val sig = quantumSignal.value
        val bundle = indicators.value
        if (tick == null || sig == null || bundle == null) {
            _aiState.value = AiUiState.Error("Waiting for live market candles before running AI analysis.")
            return
        }
        viewModelScope.launch {
            _aiState.value = AiUiState.Loading
            val res = geminiAnalyst.analyzeMarket(tick, sig, bundle.emaSlopeAtr, mtfSummary.value)
            _aiState.value = res.fold(
                onSuccess = { AiUiState.Success(it) },
                onFailure = { AiUiState.Error(it.localizedMessage ?: "AI analysis failed.") }
            )
        }
    }

    fun setTradingMode(newMode: TradingMode) {
        if (newMode == TradingMode.LIVE && !_useMt5Gateway.value) {
            _statusBanner.value = "Connect a verified MT5 / Broker Gateway before enabling LIVE MODE."
            return
        }
        viewModelScope.launch {
            _tradingMode.value = newMode
            repository.updateTradingMode(currentUserId, newMode.name)
            if (!_useMt5Gateway.value) {
                demoBroker.connect(
                    gatewayUrl = "",
                    accountLogin = "DEMO-${currentUserId.take(6).uppercase()}",
                    apiToken = "",
                    mode = newMode,
                    initialDemoBalance = 25_000.0,
                    leverage = 100,
                    currency = "USD"
                )
            }
            _statusBanner.value = "Execution mode set to ${newMode.label}"
        }
    }

    fun connectBroker(
        useMt5: Boolean,
        gatewayUrl: String,
        accountLogin: String,
        apiToken: String,
        mode: TradingMode,
        demoBalance: Double,
        leverage: Int,
        currency: String
    ) {
        viewModelScope.launch {
            if (useMt5) {
                vault.storeSecret(CredentialVault.KEY_BROKER_ACCOUNT_LOGIN, accountLogin)
                if (apiToken.isNotBlank()) {
                    vault.storeSecret(CredentialVault.KEY_BROKER_TOKEN, apiToken)
                }
                val savedToken = apiToken.ifBlank { vault.readSecret(CredentialVault.KEY_BROKER_TOKEN) }
                val res = mt5Broker.connect(
                    gatewayUrl = gatewayUrl,
                    accountLogin = accountLogin,
                    apiToken = savedToken,
                    mode = mode,
                    initialDemoBalance = demoBalance,
                    leverage = leverage,
                    currency = currency
                )
                res.fold(
                    onSuccess = {
                        _useMt5Gateway.value = true
                        activeBroker = mt5Broker
                        _tradingMode.value = mode
                        marketManager.setMt5GatewayEndpoint(gatewayUrl, savedToken)
                        marketManager.subscribe(_selectedSymbol.value, _selectedTimeframe.value)
                        repository.saveBrokerProfile(
                            currentUserId,
                            BrokerProfileDoc(
                                id = "active_gateway",
                                userId = currentUserId,
                                name = "MT5 Gateway ($mode)",
                                providerType = "MT5_GATEWAY",
                                gatewayUrl = gatewayUrl,
                                accountMode = if (mode == TradingMode.LIVE) "LIVE" else "DEMO",
                                accountCurrency = currency,
                                leverage = leverage.toLong(),
                                initialDemoBalance = demoBalance
                            )
                        )
                        _statusBanner.value = "Connected to MT5 Gateway (${it.accountLogin})"
                    },
                    onFailure = { err ->
                        _statusBanner.value = "MT5 Gateway connection failed: ${err.message}"
                        dispatchAlert("CONNECTION", "CRITICAL", "Broker Connection Failed", err.message ?: "Error", "")
                    }
                )
            } else {
                _useMt5Gateway.value = false
                activeBroker = demoBroker
                marketManager.setMt5GatewayEndpoint("", "")
                val safeMode = if (mode == TradingMode.LIVE) TradingMode.DEMO else mode
                _tradingMode.value = safeMode
                demoBroker.connect("", accountLogin, "", safeMode, demoBalance, leverage, currency)
                repository.saveBrokerProfile(
                    currentUserId,
                    BrokerProfileDoc(
                        id = "active_demo",
                        userId = currentUserId,
                        name = "Quantum Demo Paper",
                        providerType = "PAPER_DEMO",
                        gatewayUrl = "",
                        accountMode = "DEMO",
                        accountCurrency = currency,
                        leverage = leverage.toLong(),
                        initialDemoBalance = demoBalance
                    )
                )
                _statusBanner.value = "Demo Paper Broker connected (Live Market Feed)"
            }
        }
    }

    fun disconnectBroker() {
        viewModelScope.launch {
            activeBroker.disconnect()
            marketManager.setMt5GatewayEndpoint("", "")
            _tradingMode.value = TradingMode.ANALYSIS
            dispatchAlert("CONNECTION", "WARNING", "Broker Disconnected", "Execution switched to ANALYSIS MODE", "")
            _statusBanner.value = "Broker disconnected — switched to ANALYSIS MODE"
        }
    }

    fun submitOrder(
        side: OrderSide,
        orderType: OrderType,
        volume: Double,
        limitPrice: Double?,
        stopLoss: Double,
        takeProfit: Double,
        useTrailingStop: Boolean,
        source: ExecutionSource = ExecutionSource.MANUAL
    ) {
        viewModelScope.launch {
            val sym = _selectedSymbol.value
            val tick = currentTick.value
            val settings = riskSettings.value
            val acct = _brokerAccount.value
            val positions = _openPositions.value

            val trailingDist = if (useTrailingStop && stopLoss > 0 && tick != null) {
                kotlin.math.abs(tick.last - stopLoss)
            } else 0.0

            val req = OrderRequest(
                symbol = sym,
                side = side,
                orderType = orderType,
                volume = volume,
                limitOrStopPrice = limitPrice,
                stopLoss = stopLoss,
                takeProfit = takeProfit,
                trailingStopDistance = trailingDist,
                executionSource = source
            )

            // INDEPENDENT RISK MANAGEMENT GATE (AI cannot bypass)
            val riskCheck = RiskManager.evaluateOrder(
                request = req,
                mode = _tradingMode.value,
                account = acct,
                openPositions = positions,
                tick = tick,
                feedHealth = feedHealth.value,
                settings = settings
            )

            if (!riskCheck.approved) {
                val reason = riskCheck.rejectedReason ?: "Blocked by Risk Management"
                val rule = riskCheck.violatedRule ?: "RISK_POLICY"
                recordRiskAudit(sym.symbol, rule, reason, blocked = true)
                dispatchAlert("RISK", "CRITICAL", "Order Blocked ($rule)", reason, sym.symbol)
                _statusBanner.value = "RISK BLOCKED: $reason"
                return@launch
            }

            val result = activeBroker.submitOrder(req, tick!!)
            when (result) {
                is OrderExecutionResult.Confirmed -> {
                    _statusBanner.value = result.message
                    dispatchAlert("EXECUTION", "INFO", "Order Confirmed", result.message, sym.symbol)
                }
                is OrderExecutionResult.Rejected -> {
                    _statusBanner.value = "BROKER REJECTED: ${result.reason}"
                    dispatchAlert("EXECUTION", "WARNING", "Order Rejected", result.reason, sym.symbol)
                }
            }
        }
    }

    fun closePosition(ticket: String, fraction: Double = 1.0) {
        viewModelScope.launch {
            val pos = _openPositions.value.find { it.ticket == ticket } ?: return@launch
            val tick = liveTicksCache[pos.symbol] ?: currentTick.value
            val res = activeBroker.closePosition(ticket, fraction, tick, "MANUAL_CLOSE")
            res.fold(
                onSuccess = { tradeLog ->
                    if (tradeLog != null) {
                        repository.recordClosedTrade(currentUserId, tradeLog)
                        _statusBanner.value = "Closed ${pos.symbol} (${String.format("%.2f", tradeLog.realizedPnL)})"
                    }
                },
                onFailure = { err ->
                    _statusBanner.value = "Close failed: ${err.message}"
                }
            )
        }
    }

    fun modifyPositionSlTp(ticket: String, sl: Double, tp: Double) {
        viewModelScope.launch {
            activeBroker.modifyPositionSlTp(ticket, sl, tp)
                .onSuccess { _statusBanner.value = "Updated SL/TP for $ticket" }
                .onFailure { _statusBanner.value = "Modify failed: ${it.message}" }
        }
    }

    fun closeAllPositions() {
        viewModelScope.launch {
            val closed = activeBroker.closeAllPositions(liveTicksCache, "CLOSE_ALL")
            for (t in closed) {
                repository.recordClosedTrade(currentUserId, t)
            }
            _statusBanner.value = "Closed ${closed.size} open position(s)"
        }
    }

    fun triggerEmergencyStop() {
        viewModelScope.launch {
            val current = riskSettings.value
            val updated = current.copy(
                emergencyStopActive = true,
                autoTradingEnabled = false
            )
            repository.saveRiskSettings(currentUserId, updated)
            val closed = activeBroker.closeAllPositions(liveTicksCache, "EMERGENCY_STOP")
            for (t in closed) {
                repository.recordClosedTrade(currentUserId, t)
            }
            recordRiskAudit(_selectedSymbol.value.symbol, "EMERGENCY_STOP", "User triggered Emergency Stop & closed all positions", true)
            dispatchAlert("RISK", "CRITICAL", "EMERGENCY STOP ACTIVATED", "Auto-trading disabled and ${closed.size} positions closed.", "")
            _statusBanner.value = "EMERGENCY STOP ACTIVE — Trading locked"
        }
    }

    fun releaseEmergencyStop() {
        viewModelScope.launch {
            val updated = riskSettings.value.copy(emergencyStopActive = false)
            repository.saveRiskSettings(currentUserId, updated)
            _statusBanner.value = "Emergency Lock cleared"
        }
    }

    fun saveRiskSettings(updated: RiskSettingsDoc) {
        viewModelScope.launch {
            repository.saveRiskSettings(currentUserId, updated)
                .onSuccess { _statusBanner.value = "Risk guardrails saved" }
                .onFailure { _statusBanner.value = "Save failed: ${it.message}" }
        }
    }

    fun runBacktest(
        strategy: BacktestStrategy,
        timeframe: Timeframe,
        spreadBps: Double,
        commissionBps: Double,
        slippageBps: Double
    ) {
        val sym = _selectedSymbol.value
        viewModelScope.launch {
            _backtestLoading.value = true
            try {
                val hist = marketManager.fetchHistoricalCandlesForTimeframe(sym, timeframe, 280)
                val risk = riskSettings.value
                val config = BacktestConfig(
                    symbol = sym.symbol,
                    timeframe = timeframe,
                    strategy = strategy,
                    initialCapital = 10_000.0,
                    riskPerTradePct = risk.riskPercentage,
                    spreadBps = spreadBps,
                    commissionBps = commissionBps,
                    slippageBps = slippageBps,
                    slAtrMult = risk.defaultStopLossAtrMult,
                    tpAtrMult = risk.defaultTakeProfitAtrMult
                )
                val report = BacktestEngine.run(hist, config)
                _backtestReport.value = report
                repository.saveBacktestRun(
                    currentUserId,
                    BacktestRunDoc(
                        userId = currentUserId,
                        symbol = sym.symbol,
                        timeframe = timeframe.label,
                        strategyName = strategy.label,
                        totalTrades = report.totalTrades.toLong(),
                        winRatePct = report.winRatePct,
                        profitFactor = report.profitFactor,
                        maxDrawdownPct = report.maxDrawdownPct,
                        netReturnPct = report.netReturnPct,
                        outOfSampleAccuracyPct = report.outOfSampleWinRatePct
                    )
                )
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                _statusBanner.value = "Backtest error: ${e.message}"
            } finally {
                _backtestLoading.value = false
            }
        }
    }

    fun addJournalEntry(
        symbol: String,
        ticket: String,
        setupTag: String,
        regime: String,
        emotionRating: Long,
        notes: String,
        lessons: String
    ) {
        viewModelScope.launch {
            repository.addJournalEntry(
                currentUserId,
                JournalEntryDoc(
                    userId = currentUserId,
                    symbol = symbol,
                    tradeTicket = ticket,
                    setupTag = setupTag,
                    marketRegime = regime,
                    emotionRating = emotionRating,
                    notes = notes,
                    lessonsLearned = lessons
                )
            ).onSuccess {
                _statusBanner.value = "Journal entry saved"
            }.onFailure {
                _statusBanner.value = "Failed to save journal: ${it.message}"
            }
        }
    }

    fun deleteJournalEntry(entryId: String) {
        viewModelScope.launch {
            repository.deleteJournalEntry(currentUserId, entryId)
        }
    }

    fun acknowledgeNotification(notifId: String) {
        viewModelScope.launch {
            repository.acknowledgeNotification(currentUserId, notifId)
        }
    }

    fun saveTelegramConfig(botToken: String, chatId: String) {
        vault.storeSecret(CredentialVault.KEY_TELEGRAM_BOT_TOKEN, botToken.trim())
        vault.storeSecret(CredentialVault.KEY_TELEGRAM_CHAT_ID, chatId.trim())
        _statusBanner.value = "Telegram bot credentials encrypted in KeyStore"
    }

    fun testTelegramAlert() {
        viewModelScope.launch {
            telegramNotifier.sendAlert("Connection Test", "Quantum AI Live Trading Terminal alerts active.")
                .onSuccess { _statusBanner.value = "Telegram test alert sent" }
                .onFailure { _statusBanner.value = "Telegram error: ${it.message}" }
        }
    }

    fun isTelegramConfigured(): Boolean = telegramNotifier.isConfigured()

    fun hasSavedBrokerToken(): Boolean = vault.hasSecret(CredentialVault.KEY_BROKER_TOKEN)

    fun clearStatusBanner() {
        _statusBanner.value = null
    }

    fun calculateRecommendedVolumeForUi(entry: Double, sl: Double): Double =
        RiskManager.calculateRecommendedVolume(_brokerAccount.value, entry, sl, riskSettings.value)

    private fun recordRiskAudit(symbol: String, rule: String, reason: String, blocked: Boolean) {
        val event = RiskAuditEvent(
            id = "RSK-${System.currentTimeMillis()}",
            timestampMs = System.currentTimeMillis(),
            symbol = symbol,
            ruleName = rule,
            reason = reason,
            blocked = blocked
        )
        _riskAuditEvents.value = (listOf(event) + _riskAuditEvents.value).take(40)
    }

    private fun dispatchAlert(
        category: String,
        severity: String,
        title: String,
        message: String,
        symbol: String
    ) {
        viewModelScope.launch {
            repository.addNotification(currentUserId, category, severity, title, message, symbol)
            if (telegramNotifier.isConfigured() && severity != "INFO") {
                telegramNotifier.sendAlert(title, message)
            }
        }
    }

    private fun computePortfolioMetrics(logs: List<TradeLogDoc>): PortfolioMetrics {
        if (logs.isEmpty()) return PortfolioMetrics()
        val chronological = logs.sortedBy { it.closedAtMs }
        val wins = chronological.filter { it.realizedPnL > 0 }
        val losses = chronological.filter { it.realizedPnL <= 0 }
        val grossWin = wins.sumOf { it.realizedPnL }
        val grossLoss = kotlin.math.abs(losses.sumOf { it.realizedPnL })
        val pf = if (grossLoss > 0) grossWin / grossLoss else if (grossWin > 0) 99.0 else 0.0
        val avgWin = if (wins.isNotEmpty()) grossWin / wins.size else 0.0
        val avgLoss = if (losses.isNotEmpty()) grossLoss / losses.size else 0.0

        var cum = 0.0
        var peak = 0.0
        var maxDdAmt = 0.0
        val curve = mutableListOf(0.0)
        for (t in chronological) {
            cum += t.realizedPnL
            if (cum > peak) peak = cum
            val dd = peak - cum
            if (dd > maxDdAmt) maxDdAmt = dd
            curve.add(cum)
        }
        val baseCap = 25_000.0
        val maxDdPct = (maxDdAmt / baseCap) * 100.0
        val recFactor = if (maxDdAmt > 0) cum / maxDdAmt else 0.0
        val expPayoff = cum / chronological.size

        val bySym = chronological.groupBy { it.symbol }.mapValues { (_, v) -> v.sumOf { it.realizedPnL } }
        val bySess = chronological.groupBy { it.sessionName }.mapValues { (_, v) -> v.sumOf { it.realizedPnL } }

        return PortfolioMetrics(
            totalTrades = chronological.size,
            winningTrades = wins.size,
            losingTrades = losses.size,
            winRatePct = wins.size * 100.0 / chronological.size,
            profitFactor = pf,
            averageWin = avgWin,
            averageLoss = avgLoss,
            maxDrawdownPct = maxDdPct,
            recoveryFactor = recFactor,
            expectedPayoff = expPayoff,
            netRealizedPnL = cum,
            equityCurve = curve,
            symbolBreakdown = bySym,
            sessionBreakdown = bySess
        )
    }

    private fun unwrapFirestoreError(error: Throwable, label: String) {
        val firestoreErr = generateSequence(error) { it.cause }
            .filterIsInstance<FirebaseFirestoreException>()
            .firstOrNull()
        if (firestoreErr == null && error is CancellationException) throw error
        val root = firestoreErr ?: error
        Log.w(TAG, "Error observing $label", root)
        _statusBanner.value = "Sync warning ($label): ${root.message}"
    }

    override fun onCleared() {
        super.onCleared()
        marketManager.disconnect()
    }

    companion object {
        private const val TAG = "TerminalViewModel"
    }
}
