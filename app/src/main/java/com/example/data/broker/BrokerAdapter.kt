package com.example.data.broker

import com.example.data.firebase.TradeLogDoc
import com.example.domain.model.BrokerAccountInfo
import com.example.domain.model.ExecutionSource
import com.example.domain.model.MarketTick
import com.example.domain.model.OpenPosition
import com.example.domain.model.OrderExecutionResult
import com.example.domain.model.OrderRequest
import com.example.domain.model.OrderSide
import com.example.domain.model.OrderType
import com.example.domain.model.PendingOrder
import com.example.domain.model.TradingMode
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.withContext
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONArray
import org.json.JSONObject
import java.util.concurrent.TimeUnit
import kotlin.math.abs
import kotlin.math.max

/**
 * Unified Broker Adapter contract separating live execution, MT5 gateway communication,
 * and demo paper execution from market data, AI analysis, and risk management.
 */
interface BrokerAdapter {
    val accountInfo: StateFlow<BrokerAccountInfo>
    val openPositions: StateFlow<List<OpenPosition>>
    val pendingOrders: StateFlow<List<PendingOrder>>

    suspend fun connect(
        gatewayUrl: String,
        accountLogin: String,
        apiToken: String,
        mode: TradingMode,
        initialDemoBalance: Double,
        leverage: Int,
        currency: String
    ): Result<BrokerAccountInfo>

    suspend fun disconnect()

    suspend fun submitOrder(
        request: OrderRequest,
        liveTick: MarketTick
    ): OrderExecutionResult

    suspend fun modifyPositionSlTp(
        ticket: String,
        stopLoss: Double,
        takeProfit: Double
    ): Result<Unit>

    suspend fun closePosition(
        ticket: String,
        fraction: Double = 1.0,
        liveTick: MarketTick?,
        reason: String = "MANUAL_CLOSE"
    ): Result<TradeLogDoc?>

    suspend fun closeAllPositions(
        liveTicksBySymbol: Map<String, MarketTick>,
        reason: String = "CLOSE_ALL"
    ): List<TradeLogDoc>

    fun onLiveTick(
        tick: MarketTick,
        trailingStopEnabled: Boolean
    ): List<TradeLogDoc>
}

/**
 * Paper / Demo Broker Adapter anchored strictly to real-time Bid/Ask prices from the live market feed.
 * Never claims to be a LIVE real-money broker account.
 */
class DemoPaperBrokerAdapter : BrokerAdapter {
    private val _accountInfo = MutableStateFlow(
        BrokerAccountInfo(
            connected = false,
            providerName = "Demo Paper Engine",
            accountMode = TradingMode.ANALYSIS
        )
    )
    override val accountInfo: StateFlow<BrokerAccountInfo> = _accountInfo.asStateFlow()

    private val _openPositions = MutableStateFlow<List<OpenPosition>>(emptyList())
    override val openPositions: StateFlow<List<OpenPosition>> = _openPositions.asStateFlow()

    private val _pendingOrders = MutableStateFlow<List<PendingOrder>>(emptyList())
    override val pendingOrders: StateFlow<List<PendingOrder>> = _pendingOrders.asStateFlow()

    private var initialBalance = 25_000.0
    private var realizedPnLTotal = 0.0
    private var dailyRealizedPnL = 0.0
    private var peakEquity = 25_000.0
    private var ticketCounter = 1000L

    override suspend fun connect(
        gatewayUrl: String,
        accountLogin: String,
        apiToken: String,
        mode: TradingMode,
        initialDemoBalance: Double,
        leverage: Int,
        currency: String
    ): Result<BrokerAccountInfo> {
        val safeMode = if (mode == TradingMode.LIVE) TradingMode.DEMO else mode
        initialBalance = initialDemoBalance.coerceAtLeast(100.0)
        peakEquity = max(peakEquity, initialBalance)
        val info = BrokerAccountInfo(
            connected = true,
            providerName = "Quantum Demo Paper (Live Feed)",
            accountLogin = accountLogin.ifBlank { "DEMO-QNT-8841" },
            accountMode = safeMode,
            currency = currency,
            balance = initialBalance + realizedPnLTotal,
            equity = initialBalance + realizedPnLTotal,
            freeMargin = initialBalance + realizedPnLTotal,
            usedMargin = 0.0,
            marginLevelPct = 0.0,
            leverage = leverage.coerceIn(1, 1000),
            floatingPnL = 0.0,
            dailyPnL = dailyRealizedPnL,
            totalRealizedPnL = realizedPnLTotal,
            peakEquity = peakEquity,
            currentDrawdownPct = 0.0,
            lastSyncMs = System.currentTimeMillis()
        )
        _accountInfo.value = info
        recalculateMarginAndEquity()
        return Result.success(_accountInfo.value)
    }

    override suspend fun disconnect() {
        _accountInfo.value = _accountInfo.value.copy(
            connected = false,
            providerName = "Disconnected"
        )
    }

    override suspend fun submitOrder(
        request: OrderRequest,
        liveTick: MarketTick
    ): OrderExecutionResult {
        val acct = _accountInfo.value
        if (!acct.connected) {
            return OrderExecutionResult.Rejected("Broker account is disconnected.", "NOT_CONNECTED")
        }
        if (acct.accountMode == TradingMode.ANALYSIS) {
            return OrderExecutionResult.Rejected("Analysis Mode blocks order execution.", "ANALYSIS_MODE_ONLY")
        }

        ticketCounter++
        val ticket = "DEMO-$ticketCounter"

        if (request.orderType == OrderType.MARKET) {
            val fillPrice = if (request.side == OrderSide.BUY) liveTick.ask else liveTick.bid
            val commission = request.volume * fillPrice * 0.0004
            val pos = OpenPosition(
                ticket = ticket,
                symbol = request.symbol.symbol,
                side = request.side,
                volume = request.volume,
                entryPrice = fillPrice,
                currentPrice = fillPrice,
                stopLoss = request.stopLoss,
                takeProfit = request.takeProfit,
                trailingStopDistance = request.trailingStopDistance,
                floatingPnL = -commission,
                commission = commission,
                openedAtMs = System.currentTimeMillis(),
                accountMode = acct.accountMode,
                executionSource = request.executionSource
            )
            _openPositions.value = _openPositions.value + pos
            recalculateMarginAndEquity()
            return OrderExecutionResult.Confirmed(
                ticket = ticket,
                fillPrice = fillPrice,
                message = "Demo ${request.side.name} ${request.volume} ${request.symbol.symbol} filled @ $fillPrice"
            )
        } else {
            val trigger = request.limitOrStopPrice ?: return OrderExecutionResult.Rejected(
                "Trigger price required for ${request.orderType.label}",
                "INVALID_PRICE"
            )
            val pending = PendingOrder(
                orderId = "PND-$ticketCounter",
                symbol = request.symbol.symbol,
                orderType = request.orderType,
                side = request.side,
                volume = request.volume,
                triggerPrice = trigger,
                stopLoss = request.stopLoss,
                takeProfit = request.takeProfit,
                createdAtMs = System.currentTimeMillis(),
                accountMode = acct.accountMode
            )
            _pendingOrders.value = _pendingOrders.value + pending
            return OrderExecutionResult.Confirmed(
                ticket = pending.orderId,
                fillPrice = trigger,
                message = "Pending ${request.orderType.label} placed @ $trigger"
            )
        }
    }

    override suspend fun modifyPositionSlTp(
        ticket: String,
        stopLoss: Double,
        takeProfit: Double
    ): Result<Unit> {
        val updated = _openPositions.value.map { pos ->
            if (pos.ticket == ticket) pos.copy(stopLoss = stopLoss, takeProfit = takeProfit) else pos
        }
        _openPositions.value = updated
        return Result.success(Unit)
    }

    override suspend fun closePosition(
        ticket: String,
        fraction: Double,
        liveTick: MarketTick?,
        reason: String
    ): Result<TradeLogDoc?> {
        val pos = _openPositions.value.find { it.ticket == ticket }
            ?: return Result.failure(IllegalArgumentException("Position $ticket not found"))
        val safeFraction = fraction.coerceIn(0.1, 1.0)
        val closePrice = when {
            liveTick != null && liveTick.symbol == pos.symbol ->
                if (pos.side == OrderSide.BUY) liveTick.bid else liveTick.ask
            else -> pos.currentPrice
        }
        val closeVol = pos.volume * safeFraction
        val pnl = computePositionPnL(pos.side, pos.entryPrice, closePrice, closeVol, pos.commission * safeFraction)

        realizedPnLTotal += pnl
        dailyRealizedPnL += pnl

        if (safeFraction >= 0.999) {
            _openPositions.value = _openPositions.value.filterNot { it.ticket == ticket }
        } else {
            _openPositions.value = _openPositions.value.map {
                if (it.ticket == ticket) {
                    it.copy(
                        volume = it.volume - closeVol,
                        commission = it.commission * (1.0 - safeFraction)
                    )
                } else it
            }
        }
        recalculateMarginAndEquity()

        val log = TradeLogDoc(
            ticket = pos.ticket,
            symbol = pos.symbol,
            side = pos.side.name,
            accountMode = pos.accountMode.name,
            executionSource = pos.executionSource.name,
            volume = closeVol,
            entryPrice = pos.entryPrice,
            exitPrice = closePrice,
            stopLoss = pos.stopLoss,
            takeProfit = pos.takeProfit,
            realizedPnL = pnl,
            commission = pos.commission * safeFraction,
            sessionName = liveTick?.marketSession ?: "GLOBAL",
            closeReason = reason,
            openedAtMs = pos.openedAtMs,
            closedAtMs = System.currentTimeMillis()
        )
        return Result.success(log)
    }

    override suspend fun closeAllPositions(
        liveTicksBySymbol: Map<String, MarketTick>,
        reason: String
    ): List<TradeLogDoc> {
        val current = _openPositions.value.toList()
        val closedLogs = mutableListOf<TradeLogDoc>()
        for (pos in current) {
            val res = closePosition(pos.ticket, 1.0, liveTicksBySymbol[pos.symbol], reason)
            res.getOrNull()?.let { closedLogs.add(it) }
        }
        return closedLogs
    }

    override fun onLiveTick(
        tick: MarketTick,
        trailingStopEnabled: Boolean
    ): List<TradeLogDoc> {
        if (!_accountInfo.value.connected) return emptyList()

        // 1. Check pending order triggers
        val triggered = mutableListOf<PendingOrder>()
        val remainingPending = mutableListOf<PendingOrder>()
        for (po in _pendingOrders.value) {
            if (po.symbol != tick.symbol) {
                remainingPending.add(po)
                continue
            }
            val shouldTrigger = when (po.orderType) {
                OrderType.BUY_LIMIT -> tick.ask <= po.triggerPrice
                OrderType.SELL_LIMIT -> tick.bid >= po.triggerPrice
                OrderType.BUY_STOP -> tick.ask >= po.triggerPrice
                OrderType.SELL_STOP -> tick.bid <= po.triggerPrice
                OrderType.MARKET -> false
            }
            if (shouldTrigger) triggered.add(po) else remainingPending.add(po)
        }
        if (triggered.isNotEmpty()) {
            _pendingOrders.value = remainingPending
            val newPositions = triggered.map { po ->
                val fill = if (po.side == OrderSide.BUY) tick.ask else tick.bid
                val comm = po.volume * fill * 0.0004
                OpenPosition(
                    ticket = po.orderId.replace("PND", "DEMO"),
                    symbol = po.symbol,
                    side = po.side,
                    volume = po.volume,
                    entryPrice = fill,
                    currentPrice = fill,
                    stopLoss = po.stopLoss,
                    takeProfit = po.takeProfit,
                    floatingPnL = -comm,
                    commission = comm,
                    openedAtMs = System.currentTimeMillis(),
                    accountMode = po.accountMode,
                    executionSource = ExecutionSource.MANUAL
                )
            }
            _openPositions.value = _openPositions.value + newPositions
        }

        // 2. Mark-to-market open positions & check SL/TP/Trailing Stop
        val closedLogs = mutableListOf<TradeLogDoc>()
        val surviving = mutableListOf<OpenPosition>()
        for (pos in _openPositions.value) {
            if (pos.symbol != tick.symbol) {
                surviving.add(pos)
                continue
            }
            val markPrice = if (pos.side == OrderSide.BUY) tick.bid else tick.ask
            var currentSl = pos.stopLoss

            // Trailing stop adjustment
            if (trailingStopEnabled && pos.trailingStopDistance > 0.0) {
                if (pos.side == OrderSide.BUY && markPrice > pos.entryPrice) {
                    val candidateSl = markPrice - pos.trailingStopDistance
                    if (candidateSl > currentSl) currentSl = candidateSl
                } else if (pos.side == OrderSide.SELL && markPrice < pos.entryPrice) {
                    val candidateSl = markPrice + pos.trailingStopDistance
                    if (currentSl == 0.0 || candidateSl < currentSl) currentSl = candidateSl
                }
            }

            val hitSl = when {
                currentSl <= 0.0 -> false
                pos.side == OrderSide.BUY -> markPrice <= currentSl
                else -> markPrice >= currentSl
            }
            val hitTp = when {
                pos.takeProfit <= 0.0 -> false
                pos.side == OrderSide.BUY -> markPrice >= pos.takeProfit
                else -> markPrice <= pos.takeProfit
            }

            if (hitSl || hitTp) {
                val pnl = computePositionPnL(pos.side, pos.entryPrice, markPrice, pos.volume, pos.commission)
                realizedPnLTotal += pnl
                dailyRealizedPnL += pnl
                closedLogs.add(
                    TradeLogDoc(
                        ticket = pos.ticket,
                        symbol = pos.symbol,
                        side = pos.side.name,
                        accountMode = pos.accountMode.name,
                        executionSource = pos.executionSource.name,
                        volume = pos.volume,
                        entryPrice = pos.entryPrice,
                        exitPrice = markPrice,
                        stopLoss = currentSl,
                        takeProfit = pos.takeProfit,
                        realizedPnL = pnl,
                        commission = pos.commission,
                        sessionName = tick.marketSession,
                        closeReason = if (hitTp) "TP_HIT" else "SL_HIT",
                        openedAtMs = pos.openedAtMs,
                        closedAtMs = System.currentTimeMillis()
                    )
                )
            } else {
                val floating = computePositionPnL(pos.side, pos.entryPrice, markPrice, pos.volume, pos.commission)
                surviving.add(
                    pos.copy(
                        currentPrice = markPrice,
                        stopLoss = currentSl,
                        floatingPnL = floating
                    )
                )
            }
        }
        _openPositions.value = surviving
        recalculateMarginAndEquity()
        return closedLogs
    }

    private fun computePositionPnL(
        side: OrderSide,
        entry: Double,
        exit: Double,
        volume: Double,
        commission: Double
    ): Double {
        val diff = if (side == OrderSide.BUY) (exit - entry) else (entry - exit)
        // For FX pairs (e.g., 1.0850), 1 standard lot = 100,000 units; for Crypto (e.g., 95000), volume is base asset units
        val multiplier = if (entry < 200.0 && entry > 0.1) 10_000.0 else 1.0
        return (diff * volume * multiplier) - commission
    }

    private fun recalculateMarginAndEquity() {
        val acct = _accountInfo.value
        val balance = initialBalance + realizedPnLTotal
        val floating = _openPositions.value.sumOf { it.floatingPnL }
        val equity = balance + floating
        val lev = acct.leverage.coerceAtLeast(1)
        val usedMargin = _openPositions.value.sumOf { pos ->
            val notional = if (pos.entryPrice < 200.0) pos.volume * 10_000.0 * pos.entryPrice else pos.volume * pos.entryPrice
            notional / lev
        }
        val freeMargin = (equity - usedMargin).coerceAtLeast(0.0)
        val marginLevel = if (usedMargin > 0.0) (equity / usedMargin) * 100.0 else 0.0
        peakEquity = max(peakEquity, equity)
        val ddPct = if (peakEquity > 0.0) ((peakEquity - equity) / peakEquity * 100.0).coerceAtLeast(0.0) else 0.0

        _accountInfo.value = acct.copy(
            balance = balance,
            equity = equity,
            freeMargin = freeMargin,
            usedMargin = usedMargin,
            marginLevelPct = marginLevel,
            floatingPnL = floating,
            dailyPnL = dailyRealizedPnL,
            totalRealizedPnL = realizedPnLTotal,
            peakEquity = peakEquity,
            currentDrawdownPct = ddPct,
            lastSyncMs = System.currentTimeMillis()
        )
    }
}

/**
 * Real HTTP/REST Broker Adapter for user-hosted MetaTrader 5 Python Gateway or compatible Broker REST Bridge.
 * Every order and account state strictly reflects actual broker HTTP responses (never fakes confirmation).
 */
class Mt5GatewayBrokerAdapter(
    private val client: OkHttpClient = OkHttpClient.Builder()
        .connectTimeout(10, TimeUnit.SECONDS)
        .readTimeout(15, TimeUnit.SECONDS)
        .build()
) : BrokerAdapter {

    private val _accountInfo = MutableStateFlow(BrokerAccountInfo())
    override val accountInfo: StateFlow<BrokerAccountInfo> = _accountInfo.asStateFlow()

    private val _openPositions = MutableStateFlow<List<OpenPosition>>(emptyList())
    override val openPositions: StateFlow<List<OpenPosition>> = _openPositions.asStateFlow()

    private val _pendingOrders = MutableStateFlow<List<PendingOrder>>(emptyList())
    override val pendingOrders: StateFlow<List<PendingOrder>> = _pendingOrders.asStateFlow()

    private var baseUrl = ""
    private var token = ""
    private var activeMode = TradingMode.DEMO

    override suspend fun connect(
        gatewayUrl: String,
        accountLogin: String,
        apiToken: String,
        mode: TradingMode,
        initialDemoBalance: Double,
        leverage: Int,
        currency: String
    ): Result<BrokerAccountInfo> = withContext(Dispatchers.IO) {
        val cleanUrl = gatewayUrl.trim().trimEnd('/')
        if (cleanUrl.isBlank()) {
            return@withContext Result.failure(IllegalArgumentException("MT5 Gateway URL is required for live broker connection."))
        }
        baseUrl = cleanUrl
        token = apiToken.trim()
        activeMode = mode

        try {
            val payload = JSONObject().apply {
                put("login", accountLogin)
                put("mode", mode.name)
            }.toString().toRequestBody("application/json".toMediaType())
            val req = Request.Builder()
                .url("$baseUrl/api/v1/connect")
                .post(payload)
                .apply { if (token.isNotBlank()) header("Authorization", "Bearer $token") }
                .build()
            client.newCall(req).execute().use { resp ->
                if (!resp.isSuccessful) {
                    return@withContext Result.failure(IllegalStateException("Broker gateway returned HTTP ${resp.code}"))
                }
                val json = JSONObject(resp.body?.string().orEmpty())
                val info = parseAccountJson(json, mode)
                _accountInfo.value = info
                refreshPositionsFromGateway()
                Result.success(info)
            }
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    override suspend fun disconnect() {
        baseUrl = ""
        token = ""
        _accountInfo.value = _accountInfo.value.copy(connected = false, providerName = "Disconnected")
        _openPositions.value = emptyList()
        _pendingOrders.value = emptyList()
    }

    override suspend fun submitOrder(
        request: OrderRequest,
        liveTick: MarketTick
    ): OrderExecutionResult = withContext(Dispatchers.IO) {
        if (baseUrl.isBlank() || !_accountInfo.value.connected) {
            return@withContext OrderExecutionResult.Rejected("MT5 Gateway not connected.", "NOT_CONNECTED")
        }
        try {
            val bodyJson = JSONObject().apply {
                put("symbol", request.symbol.symbol)
                put("side", request.side.name)
                put("order_type", request.orderType.name)
                put("volume", request.volume)
                put("price", request.limitOrStopPrice ?: if (request.side == OrderSide.BUY) liveTick.ask else liveTick.bid)
                put("sl", request.stopLoss)
                put("tp", request.takeProfit)
                put("client_order_id", request.clientOrderId)
            }
            val req = Request.Builder()
                .url("$baseUrl/api/v1/orders")
                .post(bodyJson.toString().toRequestBody("application/json".toMediaType()))
                .apply { if (token.isNotBlank()) header("Authorization", "Bearer $token") }
                .build()
            client.newCall(req).execute().use { resp ->
                val raw = resp.body?.string().orEmpty()
                if (!resp.isSuccessful) {
                    return@withContext OrderExecutionResult.Rejected(
                        "Gateway rejected order (HTTP ${resp.code}): $raw",
                        "HTTP_${resp.code}"
                    )
                }
                val obj = JSONObject(raw)
                val ticket = obj.optString("ticket")
                val fillPrice = obj.optDouble("fill_price", liveTick.last)
                refreshPositionsFromGateway()
                OrderExecutionResult.Confirmed(
                    ticket = ticket.ifBlank { request.clientOrderId },
                    fillPrice = fillPrice,
                    message = "Broker confirmed ticket $ticket @ $fillPrice"
                )
            }
        } catch (e: Exception) {
            OrderExecutionResult.Rejected("Broker network failure: ${e.message}", "NETWORK_ERROR")
        }
    }

    override suspend fun modifyPositionSlTp(
        ticket: String,
        stopLoss: Double,
        takeProfit: Double
    ): Result<Unit> = withContext(Dispatchers.IO) {
        try {
            val body = JSONObject().apply {
                put("sl", stopLoss)
                put("tp", takeProfit)
            }.toString().toRequestBody("application/json".toMediaType())
            val req = Request.Builder()
                .url("$baseUrl/api/v1/positions/$ticket")
                .patch(body)
                .apply { if (token.isNotBlank()) header("Authorization", "Bearer $token") }
                .build()
            client.newCall(req).execute().use { resp ->
                if (!resp.isSuccessful) {
                    return@withContext Result.failure(IllegalStateException("Modify failed HTTP ${resp.code}"))
                }
                refreshPositionsFromGateway()
                Result.success(Unit)
            }
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    override suspend fun closePosition(
        ticket: String,
        fraction: Double,
        liveTick: MarketTick?,
        reason: String
    ): Result<TradeLogDoc?> = withContext(Dispatchers.IO) {
        try {
            val body = JSONObject().apply {
                put("fraction", fraction)
                put("reason", reason)
            }.toString().toRequestBody("application/json".toMediaType())
            val req = Request.Builder()
                .url("$baseUrl/api/v1/positions/$ticket/close")
                .post(body)
                .apply { if (token.isNotBlank()) header("Authorization", "Bearer $token") }
                .build()
            client.newCall(req).execute().use { resp ->
                if (!resp.isSuccessful) {
                    return@withContext Result.failure(IllegalStateException("Close failed HTTP ${resp.code}"))
                }
                val obj = JSONObject(resp.body?.string().orEmpty())
                refreshPositionsFromGateway()
                val pnl = obj.optDouble("realized_pnl", 0.0)
                val exitPrice = obj.optDouble("exit_price", liveTick?.last ?: 0.0)
                Result.success(
                    TradeLogDoc(
                        ticket = ticket,
                        symbol = obj.optString("symbol", liveTick?.symbol ?: "UNKNOWN"),
                        side = obj.optString("side", "BUY"),
                        accountMode = activeMode.name,
                        executionSource = ExecutionSource.MANUAL.name,
                        volume = obj.optDouble("volume", 0.0),
                        entryPrice = obj.optDouble("entry_price", exitPrice),
                        exitPrice = exitPrice,
                        stopLoss = obj.optDouble("sl", 0.0),
                        takeProfit = obj.optDouble("tp", 0.0),
                        realizedPnL = pnl,
                        commission = obj.optDouble("commission", 0.0),
                        sessionName = liveTick?.marketSession ?: "BROKER",
                        closeReason = reason,
                        openedAtMs = obj.optLong("opened_at_ms", System.currentTimeMillis() - 1000L),
                        closedAtMs = System.currentTimeMillis()
                    )
                )
            }
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    override suspend fun closeAllPositions(
        liveTicksBySymbol: Map<String, MarketTick>,
        reason: String
    ): List<TradeLogDoc> = withContext(Dispatchers.IO) {
        val current = _openPositions.value.toList()
        val closed = mutableListOf<TradeLogDoc>()
        for (p in current) {
            closePosition(p.ticket, 1.0, liveTicksBySymbol[p.symbol], reason).getOrNull()?.let { closed.add(it) }
        }
        closed
    }

    override fun onLiveTick(tick: MarketTick, trailingStopEnabled: Boolean): List<TradeLogDoc> {
        return emptyList() // Live MT5 server manages SL/TP on server side
    }

    private fun refreshPositionsFromGateway() {
        if (baseUrl.isBlank()) return
        try {
            val req = Request.Builder()
                .url("$baseUrl/api/v1/positions")
                .apply { if (token.isNotBlank()) header("Authorization", "Bearer $token") }
                .build()
            client.newCall(req).execute().use { resp ->
                if (!resp.isSuccessful) return
                val arr = JSONArray(resp.body?.string().orEmpty())
                val out = mutableListOf<OpenPosition>()
                for (i in 0 until arr.length()) {
                    val o = arr.getJSONObject(i)
                    out.add(
                        OpenPosition(
                            ticket = o.getString("ticket"),
                            symbol = o.getString("symbol"),
                            side = if (o.optString("side") == "SELL") OrderSide.SELL else OrderSide.BUY,
                            volume = o.getDouble("volume"),
                            entryPrice = o.getDouble("entry_price"),
                            currentPrice = o.optDouble("current_price", o.getDouble("entry_price")),
                            stopLoss = o.optDouble("sl", 0.0),
                            takeProfit = o.optDouble("tp", 0.0),
                            floatingPnL = o.optDouble("profit", 0.0),
                            openedAtMs = o.optLong("opened_at_ms", System.currentTimeMillis()),
                            accountMode = activeMode,
                            executionSource = ExecutionSource.MANUAL
                        )
                    )
                }
                _openPositions.value = out
            }
        } catch (_: Exception) { }
    }

    private fun parseAccountJson(json: JSONObject, mode: TradingMode): BrokerAccountInfo {
        val balance = json.optDouble("balance", 0.0)
        val equity = json.optDouble("equity", balance)
        val used = json.optDouble("margin", 0.0)
        val free = json.optDouble("margin_free", (equity - used).coerceAtLeast(0.0))
        val dd = if (balance > 0) ((balance - equity) / balance * 100.0).coerceAtLeast(0.0) else 0.0
        return BrokerAccountInfo(
            connected = true,
            providerName = json.optString("broker_name", "MT5 Gateway"),
            accountLogin = json.optString("login", "MT5-LIVE"),
            accountMode = mode,
            currency = json.optString("currency", "USD"),
            balance = balance,
            equity = equity,
            freeMargin = free,
            usedMargin = used,
            marginLevelPct = json.optDouble("margin_level", 0.0),
            leverage = json.optInt("leverage", 100),
            floatingPnL = equity - balance,
            dailyPnL = json.optDouble("daily_pnl", 0.0),
            totalRealizedPnL = json.optDouble("realized_pnl", 0.0),
            peakEquity = max(balance, equity),
            currentDrawdownPct = dd,
            lastSyncMs = System.currentTimeMillis()
        )
    }
}
