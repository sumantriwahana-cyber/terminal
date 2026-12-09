package com.example.ui.components

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.gestures.detectTransformGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.MaterialTheme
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
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.example.domain.model.Candle
import com.example.domain.model.OpenPosition
import com.example.domain.quant.IndicatorBundle
import com.example.domain.quant.QuantumSignal
import com.example.domain.quant.SignalAction
import com.example.ui.ChartOverlayConfig
import com.example.ui.ChartType
import com.example.ui.OscillatorPane
import com.example.ui.theme.QuantumAmber
import com.example.ui.theme.QuantumBearish
import com.example.ui.theme.QuantumBullish
import com.example.ui.theme.QuantumCyan
import com.example.ui.theme.QuantumGlassBorder
import com.example.ui.theme.QuantumIndigo
import com.example.ui.theme.QuantumObsidian
import com.example.ui.theme.QuantumSurfaceElevated
import com.example.ui.theme.QuantumTextMuted
import com.example.ui.theme.QuantumTextSecondary
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

@Composable
fun QuantumChartCanvas(
    candles: List<Candle>,
    indicators: IndicatorBundle?,
    signal: QuantumSignal?,
    openPositions: List<OpenPosition>,
    config: ChartOverlayConfig,
    priceDecimals: Int,
    modifier: Modifier = Modifier
) {
    var visibleCount by remember { mutableIntStateOf(65) }
    var scrollOffsetFromRight by remember { mutableIntStateOf(0) }
    var crosshairIndex by remember { mutableStateOf<Int?>(null) }
    var dragAccum by remember { mutableFloatStateOf(0f) }

    val total = candles.size
    val clampedVisible = visibleCount.coerceIn(20, max(20, min(180, total)))
    val maxOffset = max(0, total - clampedVisible)
    val safeOffset = scrollOffsetFromRight.coerceIn(0, maxOffset)
    val startIdx = max(0, total - clampedVisible - safeOffset)
    val endIdx = min(total, startIdx + clampedVisible)
    val visibleCandles = if (total > 0) candles.subList(startIdx, endIdx) else emptyList()

    val inspectedIdx = crosshairIndex?.coerceIn(startIdx, max(startIdx, endIdx - 1))
    val inspectedCandle = if (inspectedIdx != null && inspectedIdx in candles.indices) candles[inspectedIdx] else candles.lastOrNull()

    Column(
        modifier = modifier
            .fillMaxWidth()
            .clip(MaterialTheme.shapes.medium)
            .background(QuantumObsidian)
            .border(1.dp, QuantumGlassBorder, MaterialTheme.shapes.medium)
            .padding(10.dp)
    ) {
        // Crosshair / OHLCV Inspector Strip
        if (inspectedCandle != null) {
            val fmt = remember { SimpleDateFormat("MM/dd HH:mm", Locale.US) }
            val isBull = inspectedCandle.close >= inspectedCandle.open
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text(
                    text = fmt.format(Date(inspectedCandle.openTimeMs)),
                    style = MaterialTheme.typography.labelSmall,
                    color = QuantumTextSecondary
                )
                Text(
                    text = "O:${formatPrice(inspectedCandle.open, priceDecimals)} " +
                        "H:${formatPrice(inspectedCandle.high, priceDecimals)} " +
                        "L:${formatPrice(inspectedCandle.low, priceDecimals)} " +
                        "C:${formatPrice(inspectedCandle.close, priceDecimals)}",
                    style = MaterialTheme.typography.labelSmall,
                    color = if (isBull) QuantumBullish else QuantumBearish,
                    fontWeight = FontWeight.Medium
                )
            }
            if (indicators != null && inspectedIdx != null && inspectedIdx in indicators.rsi14.indices) {
                Text(
                    text = "EMA9:${formatPrice(indicators.ema9[inspectedIdx], priceDecimals)}  " +
                        "EMA21:${formatPrice(indicators.ema21[inspectedIdx], priceDecimals)}  " +
                        "RSI:${String.format(Locale.US, "%.1f", indicators.rsi14[inspectedIdx])}  " +
                        "ATR:${formatPrice(indicators.atr14[inspectedIdx], priceDecimals)}",
                    style = MaterialTheme.typography.labelSmall,
                    color = QuantumCyan
                )
            }
        } else {
            Text(
                text = "Connecting to live candle stream...",
                style = MaterialTheme.typography.labelMedium,
                color = QuantumTextMuted
            )
        }

        Spacer(Modifier.height(6.dp))

        Box(
            modifier = Modifier
                .fillMaxWidth()
                .height(310.dp)
                .pointerInput(total) {
                    detectTransformGestures { _, pan, zoom, _ ->
                        if (zoom != 1f) {
                            visibleCount = (visibleCount / zoom).roundToInt().coerceIn(20, 180)
                        }
                        dragAccum += pan.x
                        val stepPx = 14f
                        if (abs(dragAccum) >= stepPx) {
                            val deltaBars = (dragAccum / stepPx).toInt()
                            scrollOffsetFromRight = (scrollOffsetFromRight + deltaBars).coerceIn(0, max(0, total - visibleCount))
                            dragAccum -= deltaBars * stepPx
                        }
                    }
                }
                .pointerInput(startIdx, endIdx) {
                    detectTapGestures { offset ->
                        if (visibleCandles.isEmpty()) return@detectTapGestures
                        val rel = ((offset.x / size.width) * visibleCandles.size).toInt()
                        val tapped = (startIdx + rel).coerceIn(startIdx, endIdx - 1)
                        crosshairIndex = if (crosshairIndex == tapped) null else tapped
                    }
                }
        ) {
            if (visibleCandles.isEmpty()) {
                Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                    Text(
                        "Loading live market bars...",
                        style = MaterialTheme.typography.bodyMedium,
                        color = QuantumTextMuted
                    )
                }
            } else {
                Canvas(modifier = Modifier.fillMaxSize()) {
                    val pricePaneHeight = size.height * 0.72f
                    val oscTop = size.height * 0.76f
                    val oscHeight = size.height * 0.24f
                    val chartWidth = size.width - 12.dp.toPx()

                    // Price bounds
                    var minP = visibleCandles.minOf { it.low }
                    var maxP = visibleCandles.maxOf { it.high }
                    if (signal != null && signal.stopLoss > 0 && signal.takeProfit > 0) {
                        minP = min(minP, signal.stopLoss)
                        maxP = max(maxP, signal.takeProfit)
                    }
                    val pad = (maxP - minP).coerceAtLeast(1e-6) * 0.08
                    minP -= pad
                    maxP += pad
                    val range = (maxP - minP).coerceAtLeast(1e-6)

                    fun yForPrice(p: Double): Float =
                        pricePaneHeight - (((p - minP) / range).toFloat() * pricePaneHeight)

                    val stepX = chartWidth / visibleCandles.size.coerceAtLeast(1)
                    val candleWidth = max(3f, stepX * 0.65f)

                    // Subtle grid lines
                    for (g in 1..4) {
                        val y = pricePaneHeight * (g / 5f)
                        drawLine(
                            color = QuantumGlassBorder.copy(alpha = 0.25f),
                            start = Offset(0f, y),
                            end = Offset(chartWidth, y),
                            strokeWidth = 1f
                        )
                    }

                    // Ichimoku Cloud fill / spans
                    if (config.showIchimoku && indicators != null) {
                        val pathA = Path()
                        val pathB = Path()
                        visibleCandles.indices.forEach { localIdx ->
                            val idx = startIdx + localIdx
                            val x = localIdx * stepX + stepX / 2f
                            val yA = yForPrice(indicators.ichimoku.senkouSpanA[idx])
                            val yB = yForPrice(indicators.ichimoku.senkouSpanB[idx])
                            if (localIdx == 0) {
                                pathA.moveTo(x, yA)
                                pathB.moveTo(x, yB)
                            } else {
                                pathA.lineTo(x, yA)
                                pathB.lineTo(x, yB)
                            }
                        }
                        drawPath(pathA, color = QuantumBullish.copy(alpha = 0.45f), style = Stroke(1.5f))
                        drawPath(pathB, color = QuantumBearish.copy(alpha = 0.45f), style = Stroke(1.5f))
                    }

                    // Bollinger Bands
                    if (config.showBollinger && indicators != null) {
                        val upperP = Path()
                        val lowerP = Path()
                        visibleCandles.indices.forEach { localIdx ->
                            val idx = startIdx + localIdx
                            val x = localIdx * stepX + stepX / 2f
                            val yU = yForPrice(indicators.bollinger.upper[idx])
                            val yL = yForPrice(indicators.bollinger.lower[idx])
                            if (localIdx == 0) {
                                upperP.moveTo(x, yU)
                                lowerP.moveTo(x, yL)
                            } else {
                                upperP.lineTo(x, yU)
                                lowerP.lineTo(x, yL)
                            }
                        }
                        drawPath(upperP, color = QuantumIndigo.copy(alpha = 0.7f), style = Stroke(1.5f))
                        drawPath(lowerP, color = QuantumIndigo.copy(alpha = 0.7f), style = Stroke(1.5f))
                    }

                    // Volume bars in bottom of price pane
                    if (config.showVolume) {
                        val maxVol = visibleCandles.maxOf { it.volume }.coerceAtLeast(1.0)
                        val volMaxH = pricePaneHeight * 0.22f
                        visibleCandles.forEachIndexed { localIdx, c ->
                            val x = localIdx * stepX + (stepX - candleWidth) / 2f
                            val h = ((c.volume / maxVol).toFloat() * volMaxH)
                            val col = if (c.close >= c.open) QuantumBullish.copy(alpha = 0.22f) else QuantumBearish.copy(alpha = 0.22f)
                            drawRect(
                                color = col,
                                topLeft = Offset(x, pricePaneHeight - h),
                                size = Size(candleWidth, h)
                            )
                        }
                    }

                    // Main Price Series (Candlestick / Line / Bar)
                    when (config.chartType) {
                        ChartType.CANDLESTICK -> {
                            visibleCandles.forEachIndexed { localIdx, c ->
                                val bull = c.close >= c.open
                                val color = if (bull) QuantumBullish else QuantumBearish
                                val cx = localIdx * stepX + stepX / 2f
                                drawLine(
                                    color = color,
                                    start = Offset(cx, yForPrice(c.high)),
                                    end = Offset(cx, yForPrice(c.low)),
                                    strokeWidth = 2f
                                )
                                val top = yForPrice(max(c.open, c.close))
                                val bot = yForPrice(min(c.open, c.close))
                                val bodyH = max(2f, bot - top)
                                drawRect(
                                    color = color,
                                    topLeft = Offset(cx - candleWidth / 2f, top),
                                    size = Size(candleWidth, bodyH)
                                )
                            }
                        }
                        ChartType.BAR -> {
                            visibleCandles.forEachIndexed { localIdx, c ->
                                val color = if (c.close >= c.open) QuantumBullish else QuantumBearish
                                val cx = localIdx * stepX + stepX / 2f
                                drawLine(color, Offset(cx, yForPrice(c.high)), Offset(cx, yForPrice(c.low)), 2.2f)
                                drawLine(color, Offset(cx - candleWidth / 2f, yForPrice(c.open)), Offset(cx, yForPrice(c.open)), 2.2f)
                                drawLine(color, Offset(cx, yForPrice(c.close)), Offset(cx + candleWidth / 2f, yForPrice(c.close)), 2.2f)
                            }
                        }
                        ChartType.LINE -> {
                            val linePath = Path()
                            visibleCandles.forEachIndexed { localIdx, c ->
                                val cx = localIdx * stepX + stepX / 2f
                                val cy = yForPrice(c.close)
                                if (localIdx == 0) linePath.moveTo(cx, cy) else linePath.lineTo(cx, cy)
                            }
                            drawPath(linePath, color = QuantumCyan, style = Stroke(3f))
                        }
                    }

                    // Indicator Line Overlays
                    fun drawSeriesLine(series: List<Double>, color: Color, strokeWidth: Float = 2f) {
                        if (series.size < endIdx) return
                        val path = Path()
                        visibleCandles.indices.forEach { localIdx ->
                            val idx = startIdx + localIdx
                            val x = localIdx * stepX + stepX / 2f
                            val y = yForPrice(series[idx])
                            if (localIdx == 0) path.moveTo(x, y) else path.lineTo(x, y)
                        }
                        drawPath(path, color = color, style = Stroke(strokeWidth))
                    }

                    if (indicators != null) {
                        if (config.showEma9And21) {
                            drawSeriesLine(indicators.ema9, QuantumCyan, 2.4f)
                            drawSeriesLine(indicators.ema21, QuantumAmber, 2.2f)
                        }
                        if (config.showEma50) drawSeriesLine(indicators.ema50, QuantumIndigo, 2f)
                        if (config.showSma20) drawSeriesLine(indicators.sma20, Color.White.copy(alpha = 0.7f), 1.8f)
                        if (config.showVwap) drawSeriesLine(indicators.vwap, Color(0xFFB388FF), 1.8f)
                        if (config.showParabolicSar) {
                            visibleCandles.indices.forEach { localIdx ->
                                val idx = startIdx + localIdx
                                val x = localIdx * stepX + stepX / 2f
                                val y = yForPrice(indicators.parabolicSar[idx])
                                drawCircle(QuantumAmber, radius = 2.5f, center = Offset(x, y))
                            }
                        }
                        // BUY / SELL EMA Slope Signal Markers
                        if (config.showSignals) {
                            indicators.emaSlopeAtr.buySignals.filter { it in startIdx until endIdx }.forEach { idx ->
                                val local = idx - startIdx
                                val x = local * stepX + stepX / 2f
                                val y = yForPrice(candles[idx].low) + 10f
                                drawCircle(QuantumBullish, radius = 5.5f, center = Offset(x, min(pricePaneHeight - 4f, y)))
                            }
                            indicators.emaSlopeAtr.sellSignals.filter { it in startIdx until endIdx }.forEach { idx ->
                                val local = idx - startIdx
                                val x = local * stepX + stepX / 2f
                                val y = yForPrice(candles[idx].high) - 10f
                                drawCircle(QuantumBearish, radius = 5.5f, center = Offset(x, max(4f, y)))
                            }
                        }
                    }

                    // Entry / SL / TP Lines from Signal or Open Positions
                    val dash = PathEffect.dashPathEffect(floatArrayOf(10f, 8f), 0f)
                    if (signal != null && signal.action != SignalAction.WAIT) {
                        if (signal.stopLoss in minP..maxP) {
                            val ySl = yForPrice(signal.stopLoss)
                            drawLine(QuantumBearish.copy(alpha = 0.75f), Offset(0f, ySl), Offset(chartWidth, ySl), 1.5f, pathEffect = dash)
                        }
                        if (signal.takeProfit in minP..maxP) {
                            val yTp = yForPrice(signal.takeProfit)
                            drawLine(QuantumBullish.copy(alpha = 0.75f), Offset(0f, yTp), Offset(chartWidth, yTp), 1.5f, pathEffect = dash)
                        }
                    }
                    openPositions.forEach { pos ->
                        if (pos.entryPrice in minP..maxP) {
                            val yEntry = yForPrice(pos.entryPrice)
                            drawLine(QuantumCyan, Offset(0f, yEntry), Offset(chartWidth, yEntry), 2f)
                        }
                    }

                    // Crosshair vertical & horizontal guide
                    if (inspectedIdx != null && inspectedIdx in startIdx until endIdx) {
                        val local = inspectedIdx - startIdx
                        val cx = local * stepX + stepX / 2f
                        val cy = yForPrice(candles[inspectedIdx].close)
                        drawLine(QuantumCyan.copy(alpha = 0.5f), Offset(cx, 0f), Offset(cx, pricePaneHeight), 1.2f, pathEffect = dash)
                        drawLine(QuantumCyan.copy(alpha = 0.5f), Offset(0f, cy), Offset(chartWidth, cy), 1.2f, pathEffect = dash)
                    }

                    // --- OSCILLATOR SUB-PANE ---
                    drawLine(
                        color = QuantumGlassBorder,
                        start = Offset(0f, oscTop - 4.dp.toPx()),
                        end = Offset(chartWidth, oscTop - 4.dp.toPx()),
                        strokeWidth = 1f
                    )
                    if (indicators != null) {
                        when (config.oscillator) {
                            OscillatorPane.EMA_SLOPE -> {
                                val midY = oscTop + oscHeight / 2f
                                drawLine(QuantumTextMuted.copy(alpha = 0.4f), Offset(0f, midY), Offset(chartWidth, midY), 1f)
                                val maxS = visibleCandles.indices.maxOf {
                                    abs(indicators.emaSlopeAtr.normalizedSlopeSeries[startIdx + it])
                                }.coerceAtLeast(0.2)
                                visibleCandles.indices.forEach { local ->
                                    val v = indicators.emaSlopeAtr.normalizedSlopeSeries[startIdx + local]
                                    val barH = ((abs(v) / maxS).toFloat() * (oscHeight / 2f))
                                    val col = if (v >= 0) QuantumBullish else QuantumBearish
                                    val x = local * stepX + (stepX - candleWidth) / 2f
                                    val topY = if (v >= 0) midY - barH else midY
                                    drawRect(col.copy(alpha = 0.85f), Offset(x, topY), Size(candleWidth, barH))
                                }
                            }
                            OscillatorPane.RSI -> {
                                val y70 = oscTop + oscHeight * 0.3f
                                val y30 = oscTop + oscHeight * 0.7f
                                drawLine(QuantumBearish.copy(alpha = 0.4f), Offset(0f, y70), Offset(chartWidth, y70), 1f, pathEffect = dash)
                                drawLine(QuantumBullish.copy(alpha = 0.4f), Offset(0f, y30), Offset(chartWidth, y30), 1f, pathEffect = dash)
                                val p = Path()
                                visibleCandles.indices.forEach { local ->
                                    val r = indicators.rsi14[startIdx + local].coerceIn(0.0, 100.0)
                                    val x = local * stepX + stepX / 2f
                                    val y = oscTop + oscHeight - ((r / 100.0).toFloat() * oscHeight)
                                    if (local == 0) p.moveTo(x, y) else p.lineTo(x, y)
                                }
                                drawPath(p, QuantumCyan, style = Stroke(2f))
                            }
                            OscillatorPane.MACD -> {
                                val midY = oscTop + oscHeight / 2f
                                val maxH = visibleCandles.indices.maxOf {
                                    abs(indicators.macd.histogram[startIdx + it])
                                }.coerceAtLeast(1e-6)
                                visibleCandles.indices.forEach { local ->
                                    val hVal = indicators.macd.histogram[startIdx + local]
                                    val bh = ((abs(hVal) / maxH).toFloat() * (oscHeight / 2f))
                                    val col = if (hVal >= 0) QuantumBullish else QuantumBearish
                                    val x = local * stepX + (stepX - candleWidth) / 2f
                                    drawRect(col.copy(alpha = 0.75f), Offset(x, if (hVal >= 0) midY - bh else midY), Size(candleWidth, bh))
                                }
                            }
                            OscillatorPane.ADX -> {
                                val p = Path()
                                visibleCandles.indices.forEach { local ->
                                    val v = indicators.adx14[startIdx + local].coerceIn(0.0, 80.0)
                                    val x = local * stepX + stepX / 2f
                                    val y = oscTop + oscHeight - ((v / 80.0).toFloat() * oscHeight)
                                    if (local == 0) p.moveTo(x, y) else p.lineTo(x, y)
                                }
                                drawPath(p, QuantumAmber, style = Stroke(2f))
                            }
                            OscillatorPane.STOCHASTIC -> {
                                val pk = Path()
                                val pd = Path()
                                visibleCandles.indices.forEach { local ->
                                    val idx = startIdx + local
                                    val x = local * stepX + stepX / 2f
                                    val yk = oscTop + oscHeight - ((indicators.stochastic.k[idx] / 100.0).toFloat() * oscHeight)
                                    val yd = oscTop + oscHeight - ((indicators.stochastic.d[idx] / 100.0).toFloat() * oscHeight)
                                    if (local == 0) {
                                        pk.moveTo(x, yk)
                                        pd.moveTo(x, yd)
                                    } else {
                                        pk.lineTo(x, yk)
                                        pd.lineTo(x, yd)
                                    }
                                }
                                drawPath(pk, QuantumCyan, style = Stroke(1.8f))
                                drawPath(pd, QuantumAmber, style = Stroke(1.8f))
                            }
                        }
                    }
                }
            }
        }

        Spacer(Modifier.height(4.dp))
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween
        ) {
            Text(
                text = "Oscillator: ${config.oscillator.label}",
                style = MaterialTheme.typography.labelSmall,
                color = QuantumCyan
            )
            Text(
                text = "Pinch/Drag Chart • Tap for Crosshair",
                style = MaterialTheme.typography.labelSmall,
                color = QuantumTextMuted
            )
        }
    }
}
