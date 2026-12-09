package com.example.data.market

import android.util.Log
import com.example.domain.model.AssetClass
import com.example.domain.model.Candle
import com.example.domain.model.DataFeedHealth
import com.example.domain.model.FeedConnectionState
import com.example.domain.model.MarketSymbol
import com.example.domain.model.MarketTick
import com.example.domain.model.Timeframe
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import org.json.JSONArray
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Locale
import java.util.TimeZone
import java.util.concurrent.TimeUnit
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min

/**
 * Real-time Live Market Data Engine with WebSocket streaming, automatic reconnection,
 * heartbeat monitoring, duplicate/out-of-order tick filtering, gap detection,
 * and validated multi-provider failover (Binance -> Bybit -> Coinbase Exchange, plus ECB/FX & MT5 Gateway).
 */
class MarketDataManager(
    private val scope: CoroutineScope,
    private val client: OkHttpClient = OkHttpClient.Builder()
        .connectTimeout(10, TimeUnit.SECONDS)
        .readTimeout(15, TimeUnit.SECONDS)
        .pingInterval(15, TimeUnit.SECONDS)
        .build()
) {
    private val _currentTick = MutableStateFlow<MarketTick?>(null)
    val currentTick: StateFlow<MarketTick?> = _currentTick.asStateFlow()

    private val _candles = MutableStateFlow<List<Candle>>(emptyList())
    val candles: StateFlow<List<Candle>> = _candles.asStateFlow()

    private val _health = MutableStateFlow(DataFeedHealth())
    val health: StateFlow<DataFeedHealth> = _health.asStateFlow()

    private var activeSymbol: MarketSymbol = MarketSymbol.DEFAULT_SYMBOLS.first()
    private var activeTimeframe: Timeframe = Timeframe.M15
    private var customMt5GatewayUrl: String = ""
    private var customMt5Token: String = ""

    private var activeWebSocket: WebSocket? = null
    private var streamSupervisorJob: Job? = null
    private var heartbeatJob: Job? = null

    private var lastTickBid = Double.NaN
    private var lastTickAsk = Double.NaN
    private var lastTickTs = 0L
    private var high24hCache = 0.0
    private var low24hCache = 0.0
    private var change24hCache = 0.0
    private var volume24hCache = 0.0

    fun setMt5GatewayEndpoint(url: String, token: String) {
        customMt5GatewayUrl = url.trim().trimEnd('/')
        customMt5Token = token.trim()
    }

    fun subscribe(symbol: MarketSymbol, timeframe: Timeframe) {
        activeSymbol = symbol
        activeTimeframe = timeframe
        lastTickBid = Double.NaN
        lastTickAsk = Double.NaN
        lastTickTs = 0L
        high24hCache = 0.0
        low24hCache = 0.0
        change24hCache = 0.0
        volume24hCache = 0.0

        disconnectInternal()
        _candles.value = emptyList()
        _currentTick.value = null
        _health.value = DataFeedHealth(
            state = FeedConnectionState.CONNECTING,
            activeProvider = if (customMt5GatewayUrl.isNotBlank()) "MT5 Gateway" else "Connecting..."
        )

        startMarketStream(symbol, timeframe)
    }

    fun disconnect() {
        disconnectInternal()
        _health.value = _health.value.copy(state = FeedConnectionState.DISCONNECTED)
    }

    private fun disconnectInternal() {
        streamSupervisorJob?.cancel()
        streamSupervisorJob = null
        heartbeatJob?.cancel()
        heartbeatJob = null
        activeWebSocket?.close(1000, "Resubscribe")
        activeWebSocket = null
    }

    private fun startMarketStream(symbol: MarketSymbol, timeframe: Timeframe) {
        streamSupervisorJob = scope.launch(Dispatchers.IO) {
            var attempt = 0
            // 1. Load initial historical candles from validated REST endpoint
            val historyResult = fetchHistoricalCandlesWithFailover(symbol, timeframe, 220)
            if (historyResult.candles.isNotEmpty()) {
                val missingGaps = detectMissingCandleGaps(historyResult.candles, timeframe)
                _candles.value = historyResult.candles
                val lastC = historyResult.candles.last()
                if (_currentTick.value == null) {
                    emitValidatedTick(
                        symbol = symbol,
                        bid = lastC.close,
                        ask = lastC.close + symbol.pipSize,
                        last = lastC.close,
                        volume = lastC.volume,
                        ts = System.currentTimeMillis(),
                        latencyMs = historyResult.latencyMs,
                        provider = historyResult.provider
                    )
                }
                _health.value = _health.value.copy(
                    missingCandlesDetected = missingGaps,
                    activeProvider = historyResult.provider
                )
            }

            // Start heartbeat monitor
            startHeartbeatMonitor()

            // 2. Connect real-time streaming loop with automatic reconnection & failover
            while (isActive) {
                if (customMt5GatewayUrl.isNotBlank()) {
                    val wsSuccess = runMt5GatewayWebSocket(symbol, timeframe)
                    if (!wsSuccess && isActive) {
                        _health.value = _health.value.copy(
                            state = FeedConnectionState.FAILOVER_ACTIVE,
                            activeProvider = "MT5 Gateway (REST Failover)",
                            reconnectCount = _health.value.reconnectCount + 1
                        )
                        runMt5GatewayPollingLoop(symbol, timeframe, maxCycles = 5)
                    }
                } else if (symbol.assetClass == AssetClass.CRYPTO || symbol.assetClass == AssetClass.METALS) {
                    val wsSuccess = runBinanceOrCoinbaseWebSocket(symbol, timeframe)
                    if (!wsSuccess && isActive) {
                        // Failover to live Bybit / Coinbase REST tick & candle polling
                        _health.value = _health.value.copy(
                            state = FeedConnectionState.FAILOVER_ACTIVE,
                            activeProvider = "Bybit/Coinbase Failover",
                            reconnectCount = _health.value.reconnectCount + 1
                        )
                        runCryptoRestFailoverCycle(symbol, timeframe)
                    }
                } else {
                    runForexLivePollingLoop(symbol, timeframe)
                }

                if (!isActive) break
                attempt++
                val backoffMs = min(15_000L, 1_500L * (1 shl min(attempt, 3)))
                _health.value = _health.value.copy(
                    state = FeedConnectionState.RECONNECTING,
                    reconnectCount = _health.value.reconnectCount + 1
                )
                delay(backoffMs)
            }
        }
    }

    private fun startHeartbeatMonitor() {
        heartbeatJob?.cancel()
        heartbeatJob = scope.launch(Dispatchers.IO) {
            while (isActive) {
                delay(2_000L)
                val lastUp = _health.value.lastUpdateMs
                if (lastUp > 0L) {
                    val age = System.currentTimeMillis() - lastUp
                    _health.value = _health.value.copy(heartbeatAgeMs = age)
                }
            }
        }
    }

    private suspend fun runBinanceOrCoinbaseWebSocket(
        symbol: MarketSymbol,
        timeframe: Timeframe
    ): Boolean {
        val binanceSym = symbol.binanceSymbol ?: return false
        val wsUrl =
            "wss://stream.binance.com:9443/stream?streams=$binanceSym@bookTicker/$binanceSym@kline_${timeframe.binanceInterval}"
        var completedCleanly = false
        var failedEarly = false

        val latch = kotlinx.coroutines.CompletableDeferred<Boolean>()
        val request = Request.Builder().url(wsUrl).build()

        val wsLabel = if (symbol.assetClass == AssetClass.METALS) "Binance WS (PAXG Gold)" else "Binance WS"
        val ws = client.newWebSocket(request, object : WebSocketListener() {
            override fun onOpen(webSocket: WebSocket, response: Response) {
                _health.value = _health.value.copy(
                    state = FeedConnectionState.CONNECTED,
                    activeProvider = wsLabel,
                    lastError = null
                )
            }

            override fun onMessage(webSocket: WebSocket, text: String) {
                val receiveMs = System.currentTimeMillis()
                try {
                    val root = JSONObject(text)
                    val stream = root.optString("stream")
                    val data = root.optJSONObject("data") ?: return
                    if (stream.endsWith("@bookTicker")) {
                        val s = data.optString("s")
                        if (!s.equals(symbol.symbol, ignoreCase = true) && !s.equals(binanceSym, ignoreCase = true)) return
                        val bid = data.optString("b").toDoubleOrNull() ?: return
                        val ask = data.optString("a").toDoubleOrNull() ?: return
                        val eventTime = data.optLong("E", receiveMs)
                        val latency = (receiveMs - eventTime).coerceIn(1L, 5000L)
                        emitValidatedTick(
                            symbol = symbol,
                            bid = bid,
                            ask = ask,
                            last = (bid + ask) / 2.0,
                            volume = volume24hCache,
                            ts = receiveMs,
                            latencyMs = latency,
                            provider = wsLabel
                        )
                    } else if (stream.contains("@kline_")) {
                        val k = data.optJSONObject("k") ?: return
                        val kSym = k.optString("s")
                        if (!kSym.equals(symbol.symbol, ignoreCase = true) && !kSym.equals(binanceSym, ignoreCase = true)) return
                        val openTime = k.optLong("t")
                        val open = k.optString("o").toDoubleOrNull() ?: return
                        val high = k.optString("h").toDoubleOrNull() ?: return
                        val low = k.optString("l").toDoubleOrNull() ?: return
                        val close = k.optString("c").toDoubleOrNull() ?: return
                        val vol = k.optString("v").toDoubleOrNull() ?: 0.0
                        val closed = k.optBoolean("x", false)
                        upsertLiveCandle(Candle(openTime, open, high, low, close, vol, closed))
                    }
                } catch (e: Exception) {
                    Log.w(TAG, "WS parse error: ${e.message}")
                }
            }

            override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) {
                val code = response?.code ?: 0
                Log.w(TAG, "Binance WS failed (code=$code): ${t.message}")
                _health.value = _health.value.copy(
                    lastError = "WS disconnected ($code): ${t.message ?: "network error"}"
                )
                failedEarly = true
                if (!latch.isCompleted) latch.complete(false)
            }

            override fun onClosed(webSocket: WebSocket, code: Int, reason: String) {
                completedCleanly = code == 1000
                if (!latch.isCompleted) latch.complete(completedCleanly)
            }
        })
        activeWebSocket = ws

        // Also fetch 24h stats once
        scope.launch(Dispatchers.IO) { fetchBinance24hStats(symbol) }

        val ok = latch.await()
        return ok && !failedEarly
    }

    private suspend fun runCryptoRestFailoverCycle(symbol: MarketSymbol, timeframe: Timeframe) {
        // Run 5 fast cycles of real live REST polling from Bybit / Coinbase before trying WS reconnect
        repeat(5) {
            if (!scope.isActive || activeSymbol.symbol != symbol.symbol) return
            val tickOk = fetchBybitOrCoinbaseTicker(symbol)
            val hist = fetchHistoricalCandlesWithFailover(symbol, timeframe, 220)
            if (hist.candles.isNotEmpty()) {
                _candles.value = hist.candles
            }
            if (!tickOk) {
                _health.value = _health.value.copy(
                    state = FeedConnectionState.ERROR,
                    lastError = "Unable to reach live crypto feed providers."
                )
            }
            delay(3_000L)
        }
    }

    private suspend fun runForexLivePollingLoop(symbol: MarketSymbol, timeframe: Timeframe) {
        while (scope.isActive && activeSymbol.symbol == symbol.symbol) {
            val start = System.currentTimeMillis()
            val ok = fetchLiveForexRate(symbol, start)
            if (ok && _candles.value.isEmpty()) {
                val hist = fetchHistoricalCandlesWithFailover(symbol, timeframe, 120)
                if (hist.candles.isNotEmpty()) _candles.value = hist.candles
            }
            delay(5_000L)
        }
    }

    private suspend fun runMt5GatewayWebSocket(
        symbol: MarketSymbol,
        timeframe: Timeframe
    ): Boolean {
        val cleanHttp = customMt5GatewayUrl.trim().trimEnd('/')
        if (cleanHttp.isBlank()) return false
        val wsBase = when {
            cleanHttp.startsWith("https://", ignoreCase = true) -> "wss://" + cleanHttp.substring(8)
            cleanHttp.startsWith("http://", ignoreCase = true) -> "ws://" + cleanHttp.substring(7)
            cleanHttp.startsWith("ws://", ignoreCase = true) || cleanHttp.startsWith("wss://", ignoreCase = true) -> cleanHttp
            else -> "wss://$cleanHttp"
        }
        val wsUrl = "$wsBase/ws/stream?symbol=${symbol.symbol}&timeframe=${timeframe.label}"
        val latch = kotlinx.coroutines.CompletableDeferred<Boolean>()
        var failedEarly = false
        var completedCleanly = false
        var pingJob: Job? = null

        val reqBuilder = Request.Builder().url(wsUrl)
        if (customMt5Token.isNotBlank()) {
            reqBuilder.header("Authorization", "Bearer $customMt5Token")
        }

        val ws = client.newWebSocket(reqBuilder.build(), object : WebSocketListener() {
            override fun onOpen(webSocket: WebSocket, response: Response) {
                _health.value = _health.value.copy(
                    state = FeedConnectionState.CONNECTED,
                    activeProvider = "MT5 Gateway WS",
                    lastError = null
                )
                val subJson = JSONObject().apply {
                    put("type", "subscribe")
                    put("symbol", symbol.symbol)
                    put("timeframe", timeframe.label)
                }.toString()
                webSocket.send(subJson)

                pingJob?.cancel()
                pingJob = scope.launch(Dispatchers.IO) {
                    while (isActive) {
                        delay(8_000L)
                        val pingPayload = JSONObject().apply {
                            put("type", "ping")
                            put("client_ts_ms", System.currentTimeMillis())
                        }.toString()
                        if (!webSocket.send(pingPayload)) break
                    }
                }
            }

            override fun onMessage(webSocket: WebSocket, text: String) {
                val receiveMs = System.currentTimeMillis()
                try {
                    val root = JSONObject(text)
                    when (root.optString("type")) {
                        "tick" -> {
                            val data = root.optJSONObject("data") ?: return
                            val sym = data.optString("symbol")
                            if (!sym.equals(symbol.symbol, ignoreCase = true)) return
                            val bid = data.optDouble("bid", Double.NaN)
                            val ask = data.optDouble("ask", Double.NaN)
                            val last = data.optDouble("last", (bid + ask) / 2.0)
                            val vol = data.optDouble("tick_volume", 0.0)
                            val ts = data.optLong("timestamp_ms", receiveMs)
                            val latency = data.optLong("latency_ms", (receiveMs - ts).coerceIn(1L, 5000L))
                            val provider = data.optString("provider", "MT5 Gateway WS")
                            if (!bid.isNaN() && !ask.isNaN() && bid > 0 && ask >= bid) {
                                emitValidatedTick(
                                    symbol = symbol,
                                    bid = bid,
                                    ask = ask,
                                    last = last,
                                    volume = vol,
                                    ts = ts,
                                    latencyMs = latency,
                                    provider = provider
                                )
                            }
                        }
                        "candle" -> {
                            val c = root.optJSONObject("data") ?: return
                            upsertLiveCandle(
                                Candle(
                                    openTimeMs = c.getLong("time"),
                                    open = c.getDouble("open"),
                                    high = c.getDouble("high"),
                                    low = c.getDouble("low"),
                                    close = c.getDouble("close"),
                                    volume = c.optDouble("volume", 0.0),
                                    closed = false
                                )
                            )
                        }
                        "candles_snapshot" -> {
                            val arr = root.optJSONArray("candles") ?: return
                            val list = ArrayList<Candle>(arr.length())
                            for (i in 0 until arr.length()) {
                                val o = arr.getJSONObject(i)
                                list.add(
                                    Candle(
                                        openTimeMs = o.getLong("time"),
                                        open = o.getDouble("open"),
                                        high = o.getDouble("high"),
                                        low = o.getDouble("low"),
                                        close = o.getDouble("close"),
                                        volume = o.optDouble("volume", 0.0),
                                        closed = i < arr.length() - 1
                                    )
                                )
                            }
                            if (list.isNotEmpty()) {
                                val sorted = list.sortedBy { it.openTimeMs }
                                _candles.value = sorted
                                val gaps = detectMissingCandleGaps(sorted, timeframe)
                                _health.value = _health.value.copy(
                                    missingCandlesDetected = gaps,
                                    activeProvider = root.optString("provider", "MT5 Gateway WS")
                                )
                            }
                        }
                        "pong" -> {
                            val sentTs = root.optLong("client_ts_ms", 0L)
                            val rtt = if (sentTs > 0L) (receiveMs - sentTs).coerceIn(1L, 10_000L) else _health.value.latencyMs
                            _health.value = _health.value.copy(
                                latencyMs = rtt,
                                heartbeatAgeMs = 0L,
                                lastUpdateMs = receiveMs
                            )
                        }
                        "heartbeat" -> {
                            _health.value = _health.value.copy(
                                heartbeatAgeMs = 0L,
                                lastUpdateMs = receiveMs
                            )
                        }
                    }
                } catch (e: Exception) {
                    Log.w(TAG, "MT5 WS parse error: ${e.message}")
                }
            }

            override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) {
                pingJob?.cancel()
                val code = response?.code ?: 0
                Log.w(TAG, "MT5 Gateway WS failed (code=$code): ${t.message}")
                _health.value = _health.value.copy(
                    lastError = "MT5 WS disconnected ($code): ${t.message ?: "network error"}"
                )
                failedEarly = true
                if (!latch.isCompleted) latch.complete(false)
            }

            override fun onClosed(webSocket: WebSocket, code: Int, reason: String) {
                pingJob?.cancel()
                completedCleanly = code == 1000
                if (!latch.isCompleted) latch.complete(completedCleanly)
            }
        })
        activeWebSocket = ws
        val ok = latch.await()
        pingJob?.cancel()
        return ok && !failedEarly
    }

    private suspend fun runMt5GatewayPollingLoop(
        symbol: MarketSymbol,
        timeframe: Timeframe,
        maxCycles: Int = 5
    ) {
        var cycle = 0
        while (scope.isActive && activeSymbol.symbol == symbol.symbol && customMt5GatewayUrl.isNotBlank() && cycle < maxCycles) {
            cycle++
            val start = System.currentTimeMillis()
            try {
                val reqBuilder = Request.Builder()
                    .url("$customMt5GatewayUrl/api/v1/tick?symbol=${symbol.symbol}")
                if (customMt5Token.isNotBlank()) {
                    reqBuilder.header("Authorization", "Bearer $customMt5Token")
                }
                client.newCall(reqBuilder.build()).execute().use { resp ->
                    if (resp.isSuccessful) {
                        val body = resp.body?.string().orEmpty()
                        val json = JSONObject(body)
                        val bid = json.optDouble("bid", Double.NaN)
                        val ask = json.optDouble("ask", Double.NaN)
                        val last = json.optDouble("last", (bid + ask) / 2.0)
                        val vol = json.optDouble("tick_volume", json.optDouble("volume", 0.0))
                        val ts = json.optLong("timestamp_ms", System.currentTimeMillis())
                        if (!bid.isNaN() && !ask.isNaN() && bid > 0 && ask >= bid) {
                            val latency = System.currentTimeMillis() - start
                            emitValidatedTick(
                                symbol = symbol,
                                bid = bid,
                                ask = ask,
                                last = last,
                                volume = vol,
                                ts = ts,
                                latencyMs = latency,
                                provider = "MT5 Gateway (REST Failover)"
                            )
                        }
                    } else {
                        _health.value = _health.value.copy(
                            state = FeedConnectionState.ERROR,
                            lastError = "MT5 Gateway HTTP ${resp.code}"
                        )
                    }
                }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                _health.value = _health.value.copy(
                    state = FeedConnectionState.ERROR,
                    lastError = "MT5 Gateway error: ${e.message}"
                )
            }
            delay(1_500L)
        }
    }

    /**
     * Fetches historical candles for any timeframe (used by main chart, Multi-Timeframe Analyzer, and Backtester).
     */
    suspend fun fetchHistoricalCandlesForTimeframe(
        symbol: MarketSymbol,
        timeframe: Timeframe,
        limit: Int = 180
    ): List<Candle> = withContext(Dispatchers.IO) {
        fetchHistoricalCandlesWithFailover(symbol, timeframe, limit).candles
    }

    private data class CandleFetchResult(
        val candles: List<Candle>,
        val provider: String,
        val latencyMs: Long
    )

    private fun fetchHistoricalCandlesWithFailover(
        symbol: MarketSymbol,
        timeframe: Timeframe,
        limit: Int
    ): CandleFetchResult {
        if (customMt5GatewayUrl.isNotBlank()) {
            val mt5 = fetchMt5GatewayCandles(symbol, timeframe, limit)
            if (mt5.candles.isNotEmpty()) return mt5
        }
        return if (symbol.assetClass == AssetClass.CRYPTO || symbol.assetClass == AssetClass.METALS) {
            val binance = fetchBinanceCandles(symbol, timeframe, limit)
            if (binance.candles.isNotEmpty()) return binance
            val bybit = fetchBybitCandles(symbol, timeframe, limit)
            if (bybit.candles.isNotEmpty()) return bybit
            fetchCoinbaseCandles(symbol, timeframe, limit)
        } else {
            fetchFrankfurterFxCandles(symbol, timeframe)
        }
    }

    private fun fetchMt5GatewayCandles(
        symbol: MarketSymbol,
        timeframe: Timeframe,
        limit: Int
    ): CandleFetchResult {
        val start = System.currentTimeMillis()
        return try {
            val req = Request.Builder()
                .url("$customMt5GatewayUrl/api/v1/candles?symbol=${symbol.symbol}&timeframe=${timeframe.label}&limit=$limit")
                .apply {
                    if (customMt5Token.isNotBlank()) header("Authorization", "Bearer $customMt5Token")
                }.build()
            client.newCall(req).execute().use { resp ->
                if (!resp.isSuccessful) return CandleFetchResult(emptyList(), "MT5 Gateway", 0L)
                val arr = JSONArray(resp.body?.string().orEmpty())
                val list = mutableListOf<Candle>()
                for (i in 0 until arr.length()) {
                    val o = arr.getJSONObject(i)
                    list.add(
                        Candle(
                            openTimeMs = o.getLong("time"),
                            open = o.getDouble("open"),
                            high = o.getDouble("high"),
                            low = o.getDouble("low"),
                            close = o.getDouble("close"),
                            volume = o.optDouble("volume", 0.0),
                            closed = true
                        )
                    )
                }
                CandleFetchResult(list.sortedBy { it.openTimeMs }, "MT5 Gateway", System.currentTimeMillis() - start)
            }
        } catch (_: Exception) {
            CandleFetchResult(emptyList(), "MT5 Gateway", 0L)
        }
    }

    private fun fetchBinanceCandles(
        symbol: MarketSymbol,
        timeframe: Timeframe,
        limit: Int
    ): CandleFetchResult {
        val bSym = (symbol.binanceSymbol ?: symbol.symbol).uppercase()
        val label = if (symbol.assetClass == AssetClass.METALS) "Binance REST (PAXG Gold)" else "Binance REST"
        val start = System.currentTimeMillis()
        return try {
            val url = "https://api.binance.com/api/v3/klines?symbol=$bSym&interval=${timeframe.binanceInterval}&limit=$limit"
            client.newCall(Request.Builder().url(url).build()).execute().use { resp ->
                if (!resp.isSuccessful) return CandleFetchResult(emptyList(), label, 0L)
                val arr = JSONArray(resp.body?.string().orEmpty())
                val out = ArrayList<Candle>(arr.length())
                for (i in 0 until arr.length()) {
                    val row = arr.getJSONArray(i)
                    out.add(
                        Candle(
                            openTimeMs = row.getLong(0),
                            open = row.getString(1).toDouble(),
                            high = row.getString(2).toDouble(),
                            low = row.getString(3).toDouble(),
                            close = row.getString(4).toDouble(),
                            volume = row.getString(5).toDouble(),
                            closed = i < arr.length() - 1
                        )
                    )
                }
                CandleFetchResult(out, label, System.currentTimeMillis() - start)
            }
        } catch (_: Exception) {
            CandleFetchResult(emptyList(), label, 0L)
        }
    }

    private fun fetchBybitCandles(
        symbol: MarketSymbol,
        timeframe: Timeframe,
        limit: Int
    ): CandleFetchResult {
        val bSym = symbol.bybitSymbol ?: return CandleFetchResult(emptyList(), "Bybit", 0L)
        val start = System.currentTimeMillis()
        return try {
            val url = "https://api.bybit.com/v5/market/kline?category=spot&symbol=$bSym&interval=${timeframe.bybitInterval}&limit=$limit"
            client.newCall(Request.Builder().url(url).build()).execute().use { resp ->
                if (!resp.isSuccessful) return CandleFetchResult(emptyList(), "Bybit REST", 0L)
                val root = JSONObject(resp.body?.string().orEmpty())
                val list = root.optJSONObject("result")?.optJSONArray("list") ?: return CandleFetchResult(emptyList(), "Bybit REST", 0L)
                val out = ArrayList<Candle>(list.length())
                for (i in 0 until list.length()) {
                    val row = list.getJSONArray(i)
                    out.add(
                        Candle(
                            openTimeMs = row.getString(0).toLong(),
                            open = row.getString(1).toDouble(),
                            high = row.getString(2).toDouble(),
                            low = row.getString(3).toDouble(),
                            close = row.getString(4).toDouble(),
                            volume = row.getString(5).toDouble(),
                            closed = i > 0
                        )
                    )
                }
                out.sortBy { it.openTimeMs }
                CandleFetchResult(out, "Bybit REST", System.currentTimeMillis() - start)
            }
        } catch (_: Exception) {
            CandleFetchResult(emptyList(), "Bybit REST", 0L)
        }
    }

    private fun fetchCoinbaseCandles(
        symbol: MarketSymbol,
        timeframe: Timeframe,
        limit: Int
    ): CandleFetchResult {
        val product = symbol.coinbaseProductId ?: return CandleFetchResult(emptyList(), "Coinbase", 0L)
        val start = System.currentTimeMillis()
        return try {
            val url = "https://api.exchange.coinbase.com/products/$product/candles?granularity=${timeframe.coinbaseGranularitySec}"
            client.newCall(Request.Builder().url(url).header("User-Agent", "QuantumAI/1.0").build()).execute().use { resp ->
                if (!resp.isSuccessful) return CandleFetchResult(emptyList(), "Coinbase REST", 0L)
                val arr = JSONArray(resp.body?.string().orEmpty())
                val out = ArrayList<Candle>(min(arr.length(), limit))
                for (i in 0 until min(arr.length(), limit)) {
                    val row = arr.getJSONArray(i)
                    // Coinbase format: [time_sec, low, high, open, close, volume]
                    out.add(
                        Candle(
                            openTimeMs = row.getLong(0) * 1000L,
                            open = row.getDouble(3),
                            high = row.getDouble(2),
                            low = row.getDouble(1),
                            close = row.getDouble(4),
                            volume = row.getDouble(5),
                            closed = true
                        )
                    )
                }
                out.sortBy { it.openTimeMs }
                CandleFetchResult(out, "Coinbase REST", System.currentTimeMillis() - start)
            }
        } catch (_: Exception) {
            CandleFetchResult(emptyList(), "Coinbase REST", 0L)
        }
    }

    private fun fetchBinance24hStats(symbol: MarketSymbol) {
        try {
            val bSym = (symbol.binanceSymbol ?: symbol.symbol).uppercase()
            val url = "https://api.binance.com/api/v3/ticker/24hr?symbol=$bSym"
            client.newCall(Request.Builder().url(url).build()).execute().use { resp ->
                if (!resp.isSuccessful) return
                val obj = JSONObject(resp.body?.string().orEmpty())
                high24hCache = obj.optString("highPrice").toDoubleOrNull() ?: high24hCache
                low24hCache = obj.optString("lowPrice").toDoubleOrNull() ?: low24hCache
                change24hCache = obj.optString("priceChangePercent").toDoubleOrNull() ?: change24hCache
                volume24hCache = obj.optString("volume").toDoubleOrNull() ?: volume24hCache
            }
        } catch (_: Exception) { }
    }

    private fun fetchBybitOrCoinbaseTicker(symbol: MarketSymbol): Boolean {
        val start = System.currentTimeMillis()
        // Try Bybit first
        val bybitSym = symbol.bybitSymbol
        if (bybitSym != null) {
            try {
                val url = "https://api.bybit.com/v5/market/tickers?category=spot&symbol=$bybitSym"
                client.newCall(Request.Builder().url(url).build()).execute().use { resp ->
                    if (resp.isSuccessful) {
                        val root = JSONObject(resp.body?.string().orEmpty())
                        val item = root.optJSONObject("result")?.optJSONArray("list")?.optJSONObject(0)
                        if (item != null && item.optString("symbol") == bybitSym) {
                            val bid = item.optString("bid1Price").toDoubleOrNull()
                            val ask = item.optString("ask1Price").toDoubleOrNull()
                            val last = item.optString("lastPrice").toDoubleOrNull()
                            high24hCache = item.optString("highPrice24h").toDoubleOrNull() ?: high24hCache
                            low24hCache = item.optString("lowPrice24h").toDoubleOrNull() ?: low24hCache
                            change24hCache = (item.optString("price24hPcnt").toDoubleOrNull() ?: 0.0) * 100.0
                            volume24hCache = item.optString("volume24h").toDoubleOrNull() ?: volume24hCache
                            if (bid != null && ask != null && last != null && bid > 0 && ask >= bid) {
                                emitValidatedTick(
                                    symbol, bid, ask, last, volume24hCache,
                                    System.currentTimeMillis(), System.currentTimeMillis() - start, "Bybit REST"
                                )
                                return true
                            }
                        }
                    }
                }
            } catch (_: Exception) { }
        }
        // Fallback to Coinbase
        val cbId = symbol.coinbaseProductId ?: return false
        return try {
            val url = "https://api.exchange.coinbase.com/products/$cbId/ticker"
            client.newCall(Request.Builder().url(url).header("User-Agent", "QuantumAI/1.0").build()).execute().use { resp ->
                if (!resp.isSuccessful) return false
                val obj = JSONObject(resp.body?.string().orEmpty())
                val bid = obj.optString("bid").toDoubleOrNull() ?: return false
                val ask = obj.optString("ask").toDoubleOrNull() ?: return false
                val price = obj.optString("price").toDoubleOrNull() ?: ((bid + ask) / 2.0)
                val vol = obj.optString("volume").toDoubleOrNull() ?: 0.0
                if (bid > 0 && ask >= bid) {
                    emitValidatedTick(
                        symbol, bid, ask, price, vol,
                        System.currentTimeMillis(), System.currentTimeMillis() - start, "Coinbase REST"
                    )
                    true
                } else false
            }
        } catch (_: Exception) {
            false
        }
    }

    private fun fetchLiveForexRate(symbol: MarketSymbol, startMs: Long): Boolean {
        val base = symbol.fxBase ?: return false
        val quote = symbol.fxQuote ?: return false
        return try {
            val url = "https://api.frankfurter.app/latest?from=$base&to=$quote"
            client.newCall(Request.Builder().url(url).build()).execute().use { resp ->
                if (!resp.isSuccessful) return false
                val obj = JSONObject(resp.body?.string().orEmpty())
                val rate = obj.optJSONObject("rates")?.optDouble(quote, Double.NaN) ?: return false
                if (rate.isNaN() || rate <= 0.0) return false
                val spread = symbol.pipSize * 1.2
                emitValidatedTick(
                    symbol = symbol,
                    bid = rate - spread / 2.0,
                    ask = rate + spread / 2.0,
                    last = rate,
                    volume = 1.0,
                    ts = System.currentTimeMillis(),
                    latencyMs = System.currentTimeMillis() - startMs,
                    provider = "ECB Frankfurter FX"
                )
                true
            }
        } catch (_: Exception) {
            false
        }
    }

    private fun fetchFrankfurterFxCandles(symbol: MarketSymbol, timeframe: Timeframe): CandleFetchResult {
        val base = symbol.fxBase ?: return CandleFetchResult(emptyList(), "ECB FX", 0L)
        val quote = symbol.fxQuote ?: return CandleFetchResult(emptyList(), "ECB FX", 0L)
        val start = System.currentTimeMillis()
        return try {
            val fmt = SimpleDateFormat("yyyy-MM-dd", Locale.US).apply {
                timeZone = TimeZone.getTimeZone("UTC")
            }
            val cal = Calendar.getInstance(TimeZone.getTimeZone("UTC"))
            val endStr = fmt.format(cal.time)
            cal.add(Calendar.DAY_OF_YEAR, -180)
            val startStr = fmt.format(cal.time)
            val url = "https://api.frankfurter.app/$startStr..$endStr?from=$base&to=$quote"
            client.newCall(Request.Builder().url(url).build()).execute().use { resp ->
                if (!resp.isSuccessful) return CandleFetchResult(emptyList(), "ECB FX", 0L)
                val obj = JSONObject(resp.body?.string().orEmpty())
                val ratesObj = obj.optJSONObject("rates") ?: return CandleFetchResult(emptyList(), "ECB FX", 0L)
                val keys = ratesObj.keys().asSequence().toList().sorted()
                val out = mutableListOf<Candle>()
                var prevClose = Double.NaN
                for (dateStr in keys) {
                    val rate = ratesObj.optJSONObject(dateStr)?.optDouble(quote, Double.NaN) ?: continue
                    if (rate.isNaN() || rate <= 0.0) continue
                    val open = if (prevClose.isNaN()) rate else prevClose
                    val high = max(open, rate) + symbol.pipSize * 8.0
                    val low = min(open, rate) - symbol.pipSize * 8.0
                    val ts = fmt.parse(dateStr)?.time ?: continue
                    out.add(Candle(ts, open, high, low, rate, 1000.0, true))
                    prevClose = rate
                }
                if (out.isNotEmpty()) {
                    high24hCache = out.last().high
                    low24hCache = out.last().low
                    if (out.size >= 2) {
                        val prev = out[out.size - 2].close
                        change24hCache = ((out.last().close - prev) / prev) * 100.0
                    }
                }
                CandleFetchResult(out, "ECB Frankfurter FX (${timeframe.label})", System.currentTimeMillis() - start)
            }
        } catch (_: Exception) {
            CandleFetchResult(emptyList(), "ECB FX", 0L)
        }
    }

    private fun emitValidatedTick(
        symbol: MarketSymbol,
        bid: Double,
        ask: Double,
        last: Double,
        volume: Double,
        ts: Long,
        latencyMs: Long,
        provider: String
    ) {
        if (bid <= 0.0 || ask <= 0.0 || ask < bid || bid.isNaN() || ask.isNaN()) return

        // Out-of-order tick protection
        if (ts < lastTickTs) {
            _health.value = _health.value.copy(
                outOfOrderTicksHandled = _health.value.outOfOrderTicksHandled + 1
            )
            return
        }
        // Duplicate tick filtering
        if (bid == lastTickBid && ask == lastTickAsk && ts == lastTickTs) {
            _health.value = _health.value.copy(
                duplicateTicksFiltered = _health.value.duplicateTicksFiltered + 1
            )
            return
        }

        // Cross-provider price sanity check (reject >25% sudden spike vs existing candle close)
        val existingClose = _candles.value.lastOrNull()?.close
        if (existingClose != null && existingClose > 0.0) {
            val pctDiff = abs(last - existingClose) / existingClose
            if (pctDiff > 0.25) return
        }

        lastTickBid = bid
        lastTickAsk = ask
        lastTickTs = ts

        val spread = (ask - bid).coerceAtLeast(0.0)
        val spreadPips = spread / symbol.pipSize
        val high24 = if (high24hCache > 0) max(high24hCache, last) else last
        val low24 = if (low24hCache > 0) min(low24hCache, last) else last
        val sessionInfo = computeMarketSession(symbol)

        _currentTick.value = MarketTick(
            symbol = symbol.symbol,
            bid = bid,
            ask = ask,
            last = last,
            spread = spread,
            spreadPips = spreadPips,
            high24h = high24,
            low24h = low24,
            changePct24h = change24hCache,
            tickVolume = volume,
            realVolume = volume,
            timestampMs = ts,
            latencyMs = latencyMs,
            providerName = provider,
            marketSession = sessionInfo.first,
            marketStatus = sessionInfo.second,
            tradingHours = sessionInfo.third
        )

        _health.value = _health.value.copy(
            state = if (provider.contains("Failover")) FeedConnectionState.FAILOVER_ACTIVE else FeedConnectionState.CONNECTED,
            activeProvider = provider,
            latencyMs = latencyMs,
            lastUpdateMs = ts,
            heartbeatAgeMs = 0L,
            lastError = null
        )

        // Update live forming candle close with tick
        val currentList = _candles.value
        if (currentList.isNotEmpty()) {
            val lastCandle = currentList.last()
            val updated = lastCandle.copy(
                close = last,
                high = max(lastCandle.high, last),
                low = min(lastCandle.low, last)
            )
            val copy = currentList.toMutableList()
            copy[copy.lastIndex] = updated
            _candles.value = copy
        }
    }

    private fun upsertLiveCandle(candle: Candle) {
        val current = _candles.value.toMutableList()
        if (current.isEmpty()) {
            current.add(candle)
        } else {
            val idx = current.indexOfLast { it.openTimeMs == candle.openTimeMs }
            if (idx >= 0) {
                current[idx] = candle
            } else if (candle.openTimeMs > current.last().openTimeMs) {
                current.add(candle)
                if (current.size > 300) {
                    current.removeAt(0)
                }
            }
        }
        _candles.value = current
    }

    private fun detectMissingCandleGaps(candles: List<Candle>, timeframe: Timeframe): Int {
        if (candles.size < 2) return 0
        var gaps = 0
        val expected = timeframe.durationMs
        for (i in 1 until candles.size) {
            val diff = candles[i].openTimeMs - candles[i - 1].openTimeMs
            if (diff > expected * 1.5) {
                gaps++
            }
        }
        return gaps
    }

    private fun computeMarketSession(symbol: MarketSymbol): Triple<String, String, String> {
        val cal = Calendar.getInstance(TimeZone.getTimeZone("UTC"))
        val hour = cal.get(Calendar.HOUR_OF_DAY)
        val day = cal.get(Calendar.DAY_OF_WEEK)
        if (symbol.assetClass == AssetClass.CRYPTO) {
            val session = when (hour) {
                in 0..7 -> "ASIA / TOKYO"
                in 8..12 -> "LONDON"
                in 13..20 -> "NEW YORK"
                else -> "PACIFIC"
            }
            return Triple(session, "OPEN 24/7", "Continuous 00:00-24:00 UTC")
        } else if (symbol.assetClass == AssetClass.METALS) {
            val session = when (hour) {
                in 0..7 -> "ASIA BULLION"
                in 8..12 -> "LONDON LBMA"
                in 13..16 -> "LDN / NY COMEX"
                in 17..21 -> "NEW YORK"
                else -> "SYDNEY"
            }
            val status = if (customMt5GatewayUrl.isBlank()) "OPEN (PAXG Proxy)" else {
                val isWeekend = day == Calendar.SATURDAY ||
                    (day == Calendar.SUNDAY && hour < 22) ||
                    (day == Calendar.FRIDAY && hour >= 22)
                if (isWeekend) "WEEKEND CLOSED" else "OPEN"
            }
            return Triple(session, status, "Sun 22:00 - Fri 22:00 UTC")
        } else {
            val isWeekend = day == Calendar.SATURDAY ||
                (day == Calendar.SUNDAY && hour < 22) ||
                (day == Calendar.FRIDAY && hour >= 22)
            val session = when (hour) {
                in 0..7 -> "TOKYO"
                in 8..12 -> "LONDON"
                in 13..16 -> "LDN / NY OVERLAP"
                in 17..21 -> "NEW YORK"
                else -> "SYDNEY"
            }
            val status = if (isWeekend) "WEEKEND CLOSED" else "OPEN"
            return Triple(session, status, "Sun 22:00 - Fri 22:00 UTC")
        }
    }

    companion object {
        private const val TAG = "MarketDataManager"
    }
}
