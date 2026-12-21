'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AreaSeries,
  BarSeries,
  BaselineSeries,
  CandlestickSeries,
  ColorType,
  CrosshairMode,
  HistogramSeries,
  LineSeries,
  LineStyle,
  createChart,
  createSeriesMarkers,
  type IChartApi,
  type IPriceLine,
  type ISeriesApi,
  type SeriesMarker,
  type Time,
  type UTCTimestamp,
} from 'lightweight-charts';
import type { Candle, CandleResponse, DataStatus, Timeframe } from '@/types/market';
import { computeMany } from '@/lib/indicators/registry';
import { transformCandles } from '@/lib/chart/transforms';
import { getSymbol } from '@/lib/market/catalog';
import { api } from '@/lib/client/api';
import type { ChartTypeId, DrawingShape, IndicatorInstance } from '@/stores/terminal';

const UP = '#22c55e';
const DOWN = '#ef4444';
const GRID = '#151d29';
const BORDER = '#252d3a';

const STATUS_STYLES: Record<DataStatus, { label: string; className: string }> = {
  LIVE: { label: 'LIVE', className: 'text-emerald-300 border-emerald-500/40 bg-emerald-500/10' },
  DELAYED: { label: 'DELAYED', className: 'text-amber-300 border-amber-500/40 bg-amber-500/10' },
  HISTORICAL: { label: 'HISTORICAL', className: 'text-sky-300 border-sky-500/40 bg-sky-500/10' },
  CACHED: { label: 'CACHED', className: 'text-slate-300 border-slate-500/40 bg-slate-500/10' },
  SIMULATED: { label: 'SIMULATED', className: 'text-fuchsia-300 border-fuchsia-500/40 bg-fuchsia-500/10' },
  UNAVAILABLE: { label: 'UNAVAILABLE', className: 'text-rose-300 border-rose-500/40 bg-rose-500/10' },
};

export interface ChartStatusInfo {
  status: DataStatus;
  source: string;
  warnings: string[];
  candles: number;
}

interface Props {
  symbol: string;
  timeframe: Timeframe;
  chartType: ChartTypeId;
  indicators: IndicatorInstance[];
  activeTool: string;
  drawingColor?: string;
  drawings: DrawingShape[];
  drawingsHidden: boolean;
  drawingsLocked: boolean;
  magnet: boolean;
  onAddDrawing: (drawing: DrawingShape) => void;
  onRemoveDrawing: (id: string) => void;
  onStatus: (info: ChartStatusInfo) => void;
  onLastPrice?: (price: number | null) => void;
  height?: number | string;
}

interface LegendData {
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  time: number;
}

const TWO_POINT_TOOLS = new Set([
  'trend-line', 'ray', 'rectangle', 'fib-retracement', 'measure', 'long-position', 'short-position',
]);
const ONE_POINT_TOOLS = new Set(['horizontal', 'vertical', 'text']);

function toLineStyle(style?: 'solid' | 'dashed' | 'dotted'): LineStyle {
  if (style === 'dashed') return LineStyle.Dashed;
  if (style === 'dotted') return LineStyle.Dotted;
  return LineStyle.Solid;
}

export function TradingChart(props: Props) {
  const {
    symbol, timeframe, chartType, indicators, activeTool, drawingColor = '#22d3ee', drawings,
    drawingsHidden, drawingsLocked, magnet, onAddDrawing, onRemoveDrawing, onStatus, onLastPrice, height = '100%',
  } = props;

  const containerRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const mainSeriesRef = useRef<ISeriesApi<'Candlestick' | 'Bar' | 'Line' | 'Area' | 'Baseline'> | null>(null);
  const volumeSeriesRef = useRef<ISeriesApi<'Histogram'> | null>(null);
  const priceLinesRef = useRef<IPriceLine[]>([]);
  const candlesRef = useRef<Candle[]>([]);
  const pendingPointRef = useRef<{ time: number; price: number } | null>(null);

  const [legend, setLegend] = useState<LegendData | null>(null);
  const [pendingPoint, setPendingPoint] = useState<{ time: number; price: number } | null>(null);
  const [overlayTick, setOverlayTick] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [statusInfo, setStatusInfo] = useState<ChartStatusInfo | null>(null);
  const [buildToken, setBuildToken] = useState(0);

  const meta = useMemo(() => getSymbol(symbol), [symbol]);
  const digits = meta?.digits ?? 5;

  const indicatorsSignature = useMemo(
    () => indicators.map((i) => `${i.uid}:${i.indicatorId}:${JSON.stringify(i.params)}:${i.visible ? 1 : 0}`).join('|'),
    [indicators],
  );

  // ── Historical load ───────────────────────────────────────────────────────
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    api
      .get<CandleResponse>(`/api/market/candles?symbol=${encodeURIComponent(symbol)}&timeframe=${timeframe}&limit=1200`)
      .then((res) => {
        if (cancelled) return;
        candlesRef.current = res.candles;
        const info = { status: res.status, source: res.source, warnings: res.warnings, candles: res.candles.length };
        setStatusInfo(info);
        onStatus(info);
        setBuildToken((t) => t + 1);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : 'Failed to load candles');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [symbol, timeframe, onStatus]);

  // ── Realtime-ish polling: merge the last bar without rebuilding the chart ──
  useEffect(() => {
    const timer = setInterval(async () => {
      try {
        const res = await api.get<CandleResponse>(
          `/api/market/candles?symbol=${encodeURIComponent(symbol)}&timeframe=${timeframe}&limit=3&fresh=1`,
        );
        const incoming = res.candles;
        if (!incoming.length || !candlesRef.current.length) return;
        const series = mainSeriesRef.current;
        const transformed = transformCandles(incoming, chartTransform(chartType));
        const lastExisting = candlesRef.current[candlesRef.current.length - 1];
        const lastIncoming = incoming[incoming.length - 1];
        // Only patch the currently forming bar; full rebuild handles new bars.
        if (lastIncoming.time === lastExisting.time && series) {
          candlesRef.current[candlesRef.current.length - 1] = lastIncoming;
          const point = transformed[transformed.length - 1];
          if (chartType === 'line' || chartType === 'area' || chartType === 'baseline') {
            series.update({ time: point.time as UTCTimestamp, value: point.close });
          } else {
            series.update({
              time: point.time as UTCTimestamp,
              open: point.open,
              high: point.high,
              low: point.low,
              close: point.close,
            });
          }
          setLegend(toLegend(lastIncoming));
          onLastPrice?.(lastIncoming.close);
        } else if (lastIncoming.time > lastExisting.time) {
          const next = [...candlesRef.current, lastIncoming];
          candlesRef.current = next;
          setBuildToken((t) => t + 1);
        }
      } catch {
        // Polling failures are non-fatal; the next tick retries.
      }
    }, 5000);
    return () => clearInterval(timer);
  }, [symbol, timeframe, chartType, onLastPrice]);

  // ── Chart construction (rebuilt when data set / type / indicator set changes)
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const candles = candlesRef.current;
    if (!candles.length) return;

    chartRef.current?.remove();
    priceLinesRef.current = [];

    const chart = createChart(container, {
      autoSize: true,
      layout: {
        background: { type: ColorType.Solid, color: '#0B0E14' },
        textColor: '#8b97a8',
        fontSize: 11,
        attributionLogo: false,
        panes: { separatorColor: BORDER, separatorHoverColor: 'rgba(34,211,238,0.25)', enableResize: true },
      },
      grid: { vertLines: { color: GRID }, horzLines: { color: GRID } },
      rightPriceScale: { borderColor: BORDER, scaleMargins: { top: 0.08, bottom: 0.08 } },
      timeScale: {
        borderColor: BORDER,
        timeVisible: true,
        secondsVisible: timeframe === '1s' || timeframe === '5s' || timeframe === '10s' || timeframe === '15s' || timeframe === '30s',
        rightOffset: 4,
        barSpacing: 7,
        fixLeftEdge: false,
      },
      crosshair: {
        mode: magnet ? CrosshairMode.Magnet : CrosshairMode.Normal,
        vertLine: { color: 'rgba(148,163,184,0.5)', width: 1, style: LineStyle.Dashed, labelBackgroundColor: '#1e293b' },
        horzLine: { color: 'rgba(148,163,184,0.5)', width: 1, style: LineStyle.Dashed, labelBackgroundColor: '#1e293b' },
      },
      localization: {
        priceFormatter: (price: number) => price.toFixed(digits),
      },
      handleScale: { axisPressedMouseMove: true, mouseWheel: true, pinch: true },
    });
    chartRef.current = chart;

    const transform = chartTransform(chartType);
    const transformed = transformCandles(candles, transform);
    const priceFormat = { type: 'price' as const, precision: digits, minMove: 1 / 10 ** digits };

    let main: ISeriesApi<'Candlestick' | 'Bar' | 'Line' | 'Area' | 'Baseline'>;
    if (chartType === 'bars') {
      main = chart.addSeries(BarSeries, { upColor: UP, downColor: DOWN, thinBars: false, priceFormat });
      main.setData(transformed.map((c) => ({ time: c.time as UTCTimestamp, open: c.open, high: c.high, low: c.low, close: c.close })));
    } else if (chartType === 'line') {
      main = chart.addSeries(LineSeries, { color: '#22d3ee', lineWidth: 2, priceFormat });
      main.setData(transformed.map((c) => ({ time: c.time as UTCTimestamp, value: c.close })));
    } else if (chartType === 'area') {
      main = chart.addSeries(AreaSeries, {
        lineColor: '#22d3ee',
        topColor: 'rgba(34,211,238,0.28)',
        bottomColor: 'rgba(34,211,238,0.02)',
        lineWidth: 2,
        priceFormat,
      });
      main.setData(transformed.map((c) => ({ time: c.time as UTCTimestamp, value: c.close })));
    } else if (chartType === 'baseline') {
      const base = transformed[0]?.close ?? 0;
      main = chart.addSeries(BaselineSeries, {
        baseValue: { type: 'price', price: base },
        topLineColor: UP,
        topFillColor1: 'rgba(34,197,94,0.22)',
        topFillColor2: 'rgba(34,197,94,0.02)',
        bottomLineColor: DOWN,
        bottomFillColor1: 'rgba(239,68,68,0.02)',
        bottomFillColor2: 'rgba(239,68,68,0.2)',
        lineWidth: 2,
        priceFormat,
      });
      main.setData(transformed.map((c) => ({ time: c.time as UTCTimestamp, value: c.close })));
    } else {
      main = chart.addSeries(CandlestickSeries, {
        upColor: UP,
        downColor: DOWN,
        borderUpColor: UP,
        borderDownColor: DOWN,
        wickUpColor: 'rgba(34,197,94,0.7)',
        wickDownColor: 'rgba(239,68,68,0.7)',
        priceFormat,
      });
      main.setData(transformed.map((c) => ({ time: c.time as UTCTimestamp, open: c.open, high: c.high, low: c.low, close: c.close })));
    }
    mainSeriesRef.current = main;
    main.priceScale().applyOptions({ scaleMargins: { top: 0.08, bottom: 0.22 } });

    // Volume pane
    const volume = chart.addSeries(
      HistogramSeries,
      { priceFormat: { type: 'volume' }, priceScaleId: 'volume', lastValueVisible: false, priceLineVisible: false },
      1,
    );
    volume.priceScale().applyOptions({ scaleMargins: { top: 0.15, bottom: 0 } });
    volume.setData(
      transformed.map((c) => ({
        time: c.time as UTCTimestamp,
        value: c.volume,
        color: c.close >= c.open ? 'rgba(34,197,94,0.35)' : 'rgba(239,68,68,0.35)',
      })),
    );
    volumeSeriesRef.current = volume;

    // Indicators
    const visible = indicators.filter((i) => i.visible);
    const computed = computeMany(
      visible.map((i) => ({ id: i.indicatorId, params: i.params })),
      candles,
      { symbol, timeframe },
    );
    const markers: SeriesMarker<Time>[] = [];
    let paneCursor = 2;

    computed.forEach((result, index) => {
      if (result.error || !result.def) return;
      const indicatorPane = result.def.placement === 'pane' ? paneCursor++ : 0;
      const created: ISeriesApi<'Line' | 'Histogram'>[] = [];
      for (const s of result.output.series) {
        const paneIndex = s.pane === 'pane' ? indicatorPane : 0;
        const style = s.style === 'histogram' ? HistogramSeries : LineSeries;
        const series =
          style === HistogramSeries
            ? chart.addSeries(
                HistogramSeries,
                {
                  color: s.color,
                  priceLineVisible: false,
                  lastValueVisible: false,
                  priceFormat: { type: 'price', precision: Math.min(6, digits + 2), minMove: 1 / 10 ** Math.min(6, digits + 2) },
                },
                paneIndex,
              )
            : chart.addSeries(
                LineSeries,
                {
                  color: s.color,
                  lineWidth: (s.lineWidth ?? 2) as 1 | 2 | 3 | 4,
                  lineStyle: toLineStyle(s.lineStyle),
                  priceLineVisible: false,
                  lastValueVisible: false,
                  crosshairMarkerVisible: false,
                  priceFormat: { type: 'price', precision: Math.min(6, Math.max(2, digits)), minMove: 1 / 10 ** Math.min(6, Math.max(2, digits)) },
                },
                paneIndex,
              );
        series.setData(
          s.data.map((p) =>
            p.value === null ? { time: p.time as UTCTimestamp } : { time: p.time as UTCTimestamp, value: p.value },
          ) as never,
        );
        created.push(series as ISeriesApi<'Line' | 'Histogram'>);
      }

      // Indicator levels (oscillator guides, pivots, POC, ...)
      if (result.output.levels?.length && created.length) {
        const target = result.def.placement === 'pane' ? created[0] : main;
        for (const level of result.output.levels.slice(0, 24)) {
          priceLinesRef.current.push(
            target.createPriceLine({
              price: level.price,
              color: level.color,
              lineWidth: 1,
              lineStyle: toLineStyle(level.style),
              axisLabelVisible: true,
              title: level.label,
            }),
          );
        }
      }

      if (result.output.markers?.length) {
        for (const m of result.output.markers) {
          markers.push({
            time: m.time as UTCTimestamp,
            position: m.position,
            shape: m.shape,
            color: m.color,
            text: m.text,
          });
        }
      }
      void index;
    });

    if (markers.length) {
      markers.sort((a, b) => (a.time as number) - (b.time as number));
      createSeriesMarkers(main, markers.slice(-120));
    }

    // Last price line + initial legend
    const last = transformed[transformed.length - 1];
    if (last) {
      main.createPriceLine({
        price: last.close,
        color: last.close >= last.open ? UP : DOWN,
        lineWidth: 1,
        lineStyle: LineStyle.Dotted,
        axisLabelVisible: true,
        title: '',
      });
      setLegend(toLegend(last));
      onLastPrice?.(last.close);
    }

    chart.timeScale().subscribeVisibleLogicalRangeChange(() => setOverlayTick((t) => t + 1));
    chart.subscribeCrosshairMove((param) => {
      if (!param.time) {
        if (last) setLegend(toLegend(last));
        return;
      }
      const point = param.seriesData.get(main) as
        | { open?: number; high?: number; low?: number; close?: number; value?: number }
        | undefined;
      if (!point) return;
      const close = point.close ?? point.value ?? null;
      if (close === null) return;
      const source =
        point.open !== undefined
          ? { open: point.open, high: point.high ?? close, low: point.low ?? close, close }
          : { open: close, high: close, low: close, close };
      const volumePoint = param.seriesData.get(volume) as { value?: number } | undefined;
      setLegend({
        ...source,
        volume: volumePoint?.value ?? 0,
        time: typeof param.time === 'number' ? param.time : legendTime(transformed, close),
      });
    });

    // Fit content on first build for the symbol/timeframe.
    chart.timeScale().fitContent();

    return () => {
      chart.remove();
      chartRef.current = null;
      mainSeriesRef.current = null;
      volumeSeriesRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [buildToken, chartType, indicatorsSignature, symbol, timeframe, digits, magnet]);

  // ── Drawing interaction ───────────────────────────────────────────────────
  useEffect(() => {
    pendingPointRef.current = null;
    setPendingPoint(null);
  }, [activeTool]);
  const coordinateToPoint = useCallback(
    (event: React.MouseEvent<HTMLDivElement>) => {
      const chart = chartRef.current;
      const main = mainSeriesRef.current;
      const container = containerRef.current;
      if (!chart || !main || !container) return null;
      const rect = container.getBoundingClientRect();
      const x = event.clientX - rect.left;
      const y = event.clientY - rect.top;
      const time = chart.timeScale().coordinateToTime(x);
      const price = main.coordinateToPrice(y);
      if (time === null || price === null) return null;
      return { time: Number(time), price: Number(price) };
    },
    [],
  );

  const handleChartClick = useCallback(
    (event: React.MouseEvent<HTMLDivElement>) => {
      if (drawingsLocked) return;
      if (activeTool === 'eraser') {
        // Erase the drawing whose rendered geometry is closest to the click.
        const chart = chartRef.current;
        const main = mainSeriesRef.current;
        const container = containerRef.current;
        if (!chart || !main || !container) return;
        const rect = container.getBoundingClientRect();
        const x = event.clientX - rect.left;
        const y = event.clientY - rect.top;
        let best: { id: string; distance: number } | null = null;
        for (const drawing of drawings) {
          for (const point of drawing.points) {
            const px = chart.timeScale().timeToCoordinate(point.time as UTCTimestamp);
            const py = main.priceToCoordinate(point.price);
            if (px === null || py === null) continue;
            const distance = Math.hypot(px - x, py - y);
            if (!best || distance < best.distance) best = { id: drawing.id, distance };
          }
          if ((drawing.tool === 'horizontal' || drawing.tool === 'vertical') && drawing.points[0]) {
            const py = main.priceToCoordinate(drawing.points[0].price);
            const px = chart.timeScale().timeToCoordinate(drawing.points[0].time as UTCTimestamp);
            const distance = drawing.tool === 'horizontal' ? (py === null ? Infinity : Math.abs(py - y)) : px === null ? Infinity : Math.abs(px - x);
            if (distance < (best?.distance ?? Infinity)) best = { id: drawing.id, distance };
          }
        }
        if (best && best.distance < 18) onRemoveDrawing(best.id);
        return;
      }
      if (activeTool === 'cursor' || activeTool === 'crosshair' || activeTool === 'measure-only') return;
      const point = coordinateToPoint(event);
      if (!point) return;

      if (ONE_POINT_TOOLS.has(activeTool)) {
        onAddDrawing({
          id: Math.random().toString(36).slice(2, 10),
          tool: activeTool,
          points: [point],
          color: activeTool === 'text' ? drawingColor : drawingColor,
          payload: activeTool === 'text' ? { text: 'Note' } : undefined,
        });
        return;
      }

      if (!TWO_POINT_TOOLS.has(activeTool)) return;

      if (!pendingPointRef.current) {
        pendingPointRef.current = point;
        setPendingPoint(point);
        return;
      }
      const first = pendingPointRef.current;
      pendingPointRef.current = null;
      setPendingPoint(null);
      const risk = Math.abs(point.price - first.price);
      onAddDrawing({
        id: Math.random().toString(36).slice(2, 10),
        tool: activeTool,
        points: [first, point],
        color: activeTool.includes('short') ? '#ef4444' : activeTool.includes('long') ? '#22c55e' : drawingColor,
        payload:
          activeTool === 'long-position' || activeTool === 'short-position'
            ? { risk, reward: risk * 2, target: activeTool === 'long-position' ? point.price + risk * 2 : point.price - risk * 2 }
            : undefined,
      });
    },
    [activeTool, coordinateToPoint, drawingsLocked, onAddDrawing, drawings, onRemoveDrawing],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        pendingPointRef.current = null;
        setPendingPoint(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // ── Overlay geometry (drawings + zones) ──────────────────────────────────
  const overlay = useMemo(() => {
    const chart = chartRef.current;
    const main = mainSeriesRef.current;
    if (!chart || !main || drawingsHidden) return null;
    void overlayTick;
    const timeScale = chart.timeScale();
    const width = containerRef.current?.clientWidth ?? 0;
    const heightPx = containerRef.current?.clientHeight ?? 0;
    const x = (time: number) => timeScale.timeToCoordinate(time as UTCTimestamp);
    const y = (price: number) => main.priceToCoordinate(price);

    const shapes = drawings.map((drawing) => {
      const pts = drawing.points.map((p) => ({ x: x(p.time), y: y(p.price), price: p.price, time: p.time }));
      if (pts.some((p) => p.x === null || p.y === null)) return null;
      return { drawing, pts: pts as Array<{ x: number; y: number; price: number; time: number }> };
    });
    return { shapes: shapes.filter(Boolean) as Array<{ drawing: DrawingShape; pts: Array<{ x: number; y: number; price: number; time: number }> }>, width, heightPx };
  }, [drawings, drawingsHidden, overlayTick]);

  const status = statusInfo ? STATUS_STYLES[statusInfo.status] : STATUS_STYLES.UNAVAILABLE;

  return (
    <div className="relative flex h-full w-full flex-col overflow-hidden rounded-lg border border-[#252d3a] bg-[#0B0E14]" style={{ height }}>
      {/* Legend */}
      <div className="pointer-events-none absolute left-3 top-2 z-20 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px]">
        <span className="font-semibold tracking-wide text-slate-100">{symbol}</span>
        <span className="text-slate-500">·</span>
        <span className="text-slate-400">{timeframe}</span>
        <span className="text-slate-500">·</span>
        <span className="text-slate-400">{meta?.name ?? ''}</span>
        {legend && (
          <span className="q-mono flex flex-wrap items-center gap-x-2 text-[10.5px] text-slate-400">
            <span>O <span className="text-slate-200">{legend.open.toFixed(digits)}</span></span>
            <span>H <span className="text-emerald-300">{legend.high.toFixed(digits)}</span></span>
            <span>L <span className="text-rose-300">{legend.low.toFixed(digits)}</span></span>
            <span>C <span className={legend.close >= legend.open ? 'text-emerald-300' : 'text-rose-300'}>{legend.close.toFixed(digits)}</span></span>
            <span className="text-slate-500">V {Math.round(legend.volume).toLocaleString()}</span>
          </span>
        )}
        <span className={`rounded border px-1.5 py-0.5 text-[9px] uppercase tracking-wider ${status.className}`}>{status.label}</span>
        {statusInfo && <span className="text-[9.5px] uppercase tracking-wider text-slate-500">via {statusInfo.source}</span>}
      </div>

      {activeTool !== 'cursor' && activeTool !== 'crosshair' && (
        <div className="pointer-events-none absolute left-1/2 top-2 z-20 -translate-x-1/2 rounded border border-cyan-500/30 bg-cyan-500/10 px-2 py-1 text-[10px] text-cyan-200">
          {pendingPoint ? 'Click the second point (Esc to cancel)' : `Click to place: ${activeTool}`}
        </div>
      )}

      <div
        ref={containerRef}
        onClick={handleChartClick}
        className="relative min-h-0 flex-1"
        style={{ cursor: activeTool === 'cursor' || activeTool === 'crosshair' ? 'crosshair' : 'copy' }}
      />

      {/* SVG drawing overlay */}
      <svg className="pointer-events-none absolute inset-0 z-10 h-full w-full" aria-hidden>
        {overlay?.shapes.map(({ drawing, pts }) => (
          <DrawingShapeRender key={drawing.id} drawing={drawing} pts={pts} digits={digits} width={overlay.width} />
        ))}
        {pendingPoint && overlay && (() => {
          const chart = chartRef.current;
          const main = mainSeriesRef.current;
          if (!chart || !main) return null;
          const px = chart.timeScale().timeToCoordinate(pendingPoint.time as UTCTimestamp);
          const py = main.priceToCoordinate(pendingPoint.price);
          if (px === null || py === null) return null;
          return <circle cx={px} cy={py} r={3.5} fill="#22d3ee" />;
        })()}
      </svg>

      {loading && (
        <div className="absolute inset-0 z-30 flex items-center justify-center bg-[#0B0E14]/60">
          <div className="flex items-center gap-2 text-xs text-slate-400">
            <span className="h-3 w-3 animate-spin rounded-full border-2 border-cyan-400/40 border-t-cyan-400" />
            Loading {symbol} {timeframe}…
          </div>
        </div>
      )}
      {error && !loading && (
        <div className="absolute inset-0 z-30 flex flex-col items-center justify-center gap-2 bg-[#0B0E14]/85 p-6 text-center">
          <p className="text-sm font-medium text-rose-300">Chart data unavailable</p>
          <p className="max-w-md text-xs text-slate-400">{error}</p>
          <p className="text-[11px] text-slate-500">
            Configure a market data provider (MARKET_DATA_PROVIDERS) or keep the SIMULATED feed enabled.
          </p>
        </div>
      )}
      {statusInfo && statusInfo.status === 'SIMULATED' && (
        <div className="pointer-events-none absolute bottom-8 left-1/2 z-20 -translate-x-1/2 rounded-full border border-fuchsia-500/30 bg-fuchsia-500/10 px-3 py-1 text-[10px] uppercase tracking-wider text-fuchsia-200">
          Simulated data — not live market prices
        </div>
      )}
    </div>
  );
}

function DrawingShapeRender({
  drawing,
  pts,
  digits,
  width,
}: {
  drawing: DrawingShape;
  pts: Array<{ x: number; y: number; price: number; time: number }>;
  digits: number;
  width: number;
}) {
  const color = drawing.color || '#22d3ee';
  const [a, b] = pts;

  switch (drawing.tool) {
    case 'horizontal':
      return (
        <g>
          <line x1={0} y1={a.y} x2={width} y2={a.y} stroke={color} strokeWidth={1.5} strokeDasharray="6 4" />
          <text x={8} y={a.y - 4} fill={color} fontSize={10}>{a.price.toFixed(digits)}</text>
        </g>
      );
    case 'vertical':
      return <line x1={a.x} y1={0} x2={a.x} y2={10000} stroke={color} strokeWidth={1} strokeDasharray="4 4" opacity={0.7} />;
    case 'trend-line':
    case 'ray': {
      if (!b) return null;
      const isRay = drawing.tool === 'ray';
      const dx = b.x - a.x || 1;
      const dy = b.y - a.y;
      const endX = isRay ? width + 2000 : b.x;
      const endY = isRay ? a.y + (dy / dx) * (endX - a.x) : b.y;
      return (
        <g>
          <line x1={a.x} y1={a.y} x2={endX} y2={endY} stroke={color} strokeWidth={1.8} />
          <circle cx={a.x} cy={a.y} r={3} fill={color} />
          {!isRay && <circle cx={b.x} cy={b.y} r={3} fill={color} />}
        </g>
      );
    }
    case 'rectangle':
      if (!b) return null;
      return <rect x={Math.min(a.x, b.x)} y={Math.min(a.y, b.y)} width={Math.abs(b.x - a.x)} height={Math.abs(b.y - a.y)} fill="rgba(34,211,238,0.08)" stroke={color} strokeWidth={1.2} />;
    case 'fib-retracement': {
      if (!b) return null;
      const levels = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1];
      const top = Math.min(a.y, b.y);
      const bottom = Math.max(a.y, b.y);
      return (
        <g>
          {levels.map((level) => {
            const yPos = top + (bottom - top) * level;
            const price = a.price + (b.price - a.price) * level;
            return (
              <g key={level}>
                <line x1={Math.min(a.x, b.x)} y1={yPos} x2={Math.max(a.x, b.x)} y2={yPos} stroke={color} strokeWidth={1} strokeDasharray="3 3" opacity={0.85} />
                <text x={Math.max(a.x, b.x) + 4} y={yPos + 3} fill={color} fontSize={9}>
                  {(level * 100).toFixed(1)}% {price.toFixed(digits)}
                </text>
              </g>
            );
          })}
        </g>
      );
    }
    case 'measure': {
      if (!b) return null;
      const delta = b.price - a.price;
      const pct = a.price !== 0 ? (delta / a.price) * 100 : 0;
      return (
        <g>
          <rect x={Math.min(a.x, b.x)} y={Math.min(a.y, b.y)} width={Math.abs(b.x - a.x)} height={Math.abs(b.y - a.y)} fill={delta >= 0 ? 'rgba(34,197,94,0.12)' : 'rgba(239,68,68,0.12)'} stroke={delta >= 0 ? UP : DOWN} strokeWidth={1} />
          <text x={Math.min(a.x, b.x) + 6} y={Math.min(a.y, b.y) - 6} fill={delta >= 0 ? UP : DOWN} fontSize={10} className="q-mono">
            {delta >= 0 ? '+' : ''}{delta.toFixed(digits)} ({pct.toFixed(2)}%)
          </text>
        </g>
      );
    }
    case 'long-position':
    case 'short-position': {
      if (!b) return null;
      const isLong = drawing.tool === 'long-position';
      const riskPx = Math.abs(b.y - a.y) || 20;
      const rewardPx = riskPx * 2;
      const left = Math.min(a.x, b.x);
      const widthPx = Math.max(30, Math.abs(b.x - a.x));
      return (
        <g>
          <rect x={left} y={Math.min(a.y, b.y)} width={widthPx} height={riskPx} fill="rgba(239,68,68,0.15)" stroke={DOWN} strokeWidth={1} />
          <rect x={left} y={isLong ? a.y - rewardPx : a.y + riskPx} width={widthPx} height={rewardPx} fill="rgba(34,197,94,0.15)" stroke={UP} strokeWidth={1} />
          <text x={left + 4} y={a.y - 4} fill="#e6ebf2" fontSize={9}>Entry {a.price.toFixed(digits)}</text>
          <text x={left + 4} y={b.y + 10} fill={DOWN} fontSize={9}>Risk/Reward 1:2</text>
        </g>
      );
    }
    case 'text':
      return (
        <text x={a.x + 6} y={a.y - 6} fill={color} fontSize={11}>
          {String(drawing.payload?.text ?? 'Note')}
        </text>
      );
    case 'arrow':
      return (
        <g>
          <line x1={a.x} y1={a.y} x2={b?.x ?? a.x} y2={b?.y ?? a.y} stroke={color} strokeWidth={1.6} />
          <circle cx={b?.x ?? a.x} cy={b?.y ?? a.y} r={3} fill={color} />
        </g>
      );
    default:
      return null;
  }
}

function chartTransform(chartType: ChartTypeId) {
  switch (chartType) {
    case 'heikin-ashi': return 'heikin-ashi' as const;
    case 'renko': return 'renko' as const;
    case 'range-bars': return 'range-bars' as const;
    case 'line-break': return 'line-break' as const;
    default: return 'none' as const;
  }
}

function toLegend(candle: Candle): LegendData {
  return {
    open: candle.open,
    high: candle.high,
    low: candle.low,
    close: candle.close,
    volume: candle.volume,
    time: candle.time,
  };
}

function legendTime(candles: Candle[], close: number): number {
  const found = [...candles].reverse().find((c) => Math.abs(c.close - close) < 1e-9);
  return found?.time ?? Date.now() / 1000;
}

export { STATUS_STYLES };
