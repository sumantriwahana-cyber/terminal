package com.example.domain.model

enum class Timeframe(
    val label: String,
    val binanceInterval: String,
    val bybitInterval: String,
    val coinbaseGranularitySec: Int,
    val durationMs: Long,
    val roleDescription: String
) {
    M1("M1", "1m", "1", 60, 60_000L, "Entry Timing"),
    M5("M5", "5m", "5", 300, 300_000L, "Short-Term Trend"),
    M15("M15", "15m", "15", 900, 900_000L, "Intraday Trend"),
    M30("M30", "30m", "30", 1800, 1_800_000L, "Market Confirmation"),
    H1("H1", "1h", "60", 3600, 3_600_000L, "Primary Trend"),
    H4("H4", "4h", "240", 21600, 14_400_000L, "Major Trend"),
    D1("D1", "1d", "D", 86400, 86_400_000L, "Long-Term Direction"),
    W1("W1", "1w", "W", 86400, 604_800_000L, "Macro Cycle"),
    MN1("MN1", "1M", "M", 86400, 2_592_000_000L, "Secular Regime");

    companion object {
        val MTF_CORE = listOf(M1, M5, M15, M30, H1, H4, D1)
    }
}

enum class AssetClass {
    CRYPTO, FOREX, METALS
}

data class MarketSymbol(
    val symbol: String,
    val displayName: String,
    val assetClass: AssetClass,
    val baseCurrency: String,
    val quoteCurrency: String,
    val priceDecimals: Int,
    val pipSize: Double,
    val contractSize: Double,
    val binanceSymbol: String? = null,
    val bybitSymbol: String? = null,
    val coinbaseProductId: String? = null,
    val fxBase: String? = null,
    val fxQuote: String? = null
) {
    companion object {
        val DEFAULT_SYMBOLS = listOf(
            MarketSymbol(
                symbol = "BTCUSDT",
                displayName = "BTC / USDT",
                assetClass = AssetClass.CRYPTO,
                baseCurrency = "BTC",
                quoteCurrency = "USDT",
                priceDecimals = 2,
                pipSize = 1.0,
                contractSize = 1.0,
                binanceSymbol = "btcusdt",
                bybitSymbol = "BTCUSDT",
                coinbaseProductId = "BTC-USD"
            ),
            MarketSymbol(
                symbol = "XAUUSD",
                displayName = "XAU / USD (Gold)",
                assetClass = AssetClass.METALS,
                baseCurrency = "XAU",
                quoteCurrency = "USD",
                priceDecimals = 2,
                pipSize = 0.01,
                contractSize = 100.0,
                binanceSymbol = "paxgusdt",
                bybitSymbol = "PAXGUSDT",
                coinbaseProductId = "PAXG-USD"
            ),
            MarketSymbol(
                symbol = "ETHUSDT",
                displayName = "ETH / USDT",
                assetClass = AssetClass.CRYPTO,
                baseCurrency = "ETH",
                quoteCurrency = "USDT",
                priceDecimals = 2,
                pipSize = 0.1,
                contractSize = 1.0,
                binanceSymbol = "ethusdt",
                bybitSymbol = "ETHUSDT",
                coinbaseProductId = "ETH-USD"
            ),
            MarketSymbol(
                symbol = "SOLUSDT",
                displayName = "SOL / USDT",
                assetClass = AssetClass.CRYPTO,
                baseCurrency = "SOL",
                quoteCurrency = "USDT",
                priceDecimals = 3,
                pipSize = 0.01,
                contractSize = 1.0,
                binanceSymbol = "solusdt",
                bybitSymbol = "SOLUSDT",
                coinbaseProductId = "SOL-USD"
            ),
            MarketSymbol(
                symbol = "XRPUSDT",
                displayName = "XRP / USDT",
                assetClass = AssetClass.CRYPTO,
                baseCurrency = "XRP",
                quoteCurrency = "USDT",
                priceDecimals = 4,
                pipSize = 0.0001,
                contractSize = 1.0,
                binanceSymbol = "xrpusdt",
                bybitSymbol = "XRPUSDT",
                coinbaseProductId = "XRP-USD"
            ),
            MarketSymbol(
                symbol = "EURUSD",
                displayName = "EUR / USD",
                assetClass = AssetClass.FOREX,
                baseCurrency = "EUR",
                quoteCurrency = "USD",
                priceDecimals = 5,
                pipSize = 0.0001,
                contractSize = 100_000.0,
                fxBase = "EUR",
                fxQuote = "USD"
            ),
            MarketSymbol(
                symbol = "GBPUSD",
                displayName = "GBP / USD",
                assetClass = AssetClass.FOREX,
                baseCurrency = "GBP",
                quoteCurrency = "USD",
                priceDecimals = 5,
                pipSize = 0.0001,
                contractSize = 100_000.0,
                fxBase = "GBP",
                fxQuote = "USD"
            ),
            MarketSymbol(
                symbol = "USDJPY",
                displayName = "USD / JPY",
                assetClass = AssetClass.FOREX,
                baseCurrency = "USD",
                quoteCurrency = "JPY",
                priceDecimals = 3,
                pipSize = 0.01,
                contractSize = 100_000.0,
                fxBase = "USD",
                fxQuote = "JPY"
            )
        )
    }
}

data class MarketTick(
    val symbol: String,
    val bid: Double,
    val ask: Double,
    val last: Double,
    val spread: Double,
    val spreadPips: Double,
    val high24h: Double,
    val low24h: Double,
    val changePct24h: Double,
    val tickVolume: Double,
    val realVolume: Double,
    val timestampMs: Long,
    val latencyMs: Long,
    val providerName: String,
    val marketSession: String,
    val marketStatus: String,
    val tradingHours: String
)

data class Candle(
    val openTimeMs: Long,
    val open: Double,
    val high: Double,
    val low: Double,
    val close: Double,
    val volume: Double,
    val closed: Boolean = true
)

enum class FeedConnectionState {
    DISCONNECTED,
    CONNECTING,
    CONNECTED,
    RECONNECTING,
    FAILOVER_ACTIVE,
    ERROR
}

data class DataFeedHealth(
    val state: FeedConnectionState = FeedConnectionState.DISCONNECTED,
    val activeProvider: String = "Initializing",
    val latencyMs: Long = 0L,
    val lastUpdateMs: Long = 0L,
    val heartbeatAgeMs: Long = 0L,
    val reconnectCount: Int = 0,
    val duplicateTicksFiltered: Int = 0,
    val outOfOrderTicksHandled: Int = 0,
    val missingCandlesDetected: Int = 0,
    val lastError: String? = null
)
