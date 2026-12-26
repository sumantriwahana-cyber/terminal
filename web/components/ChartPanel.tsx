"use client";
import { useEffect, useRef } from "react";
import { createChart, type IChartApi, type UTCTimestamp } from "lightweight-charts";
import { api, type Candle } from "../lib/api";
import { useQuantum } from "../lib/store";

const TIMEFRAMES = ["M1","M5","M15","M30","H1","H4","D1","W1","MN1"];
const SYMBOLS = ["EURUSD","GBPUSD","USDJPY","AUDUSD","USDCAD","USDCHF","XAUUSD","BTCUSDT","ETHUSDT"];

export default function ChartPanel() {
  const ref = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const { accountId, symbol, timeframe, setSymbol, setTimeframe } = useQuantum();
  const stateRef = useRef({ accountId, symbol, timeframe });
  stateRef.current = { accountId, symbol, timeframe };

  useEffect(() => {
    if (!ref.current) return;
    const chart = createChart(ref.current, {
      width: ref.current.clientWidth, height: 420,
      layout: { background: { color: "transparent" }, textColor: "#9fb3c8" },
      grid: { vertLines: { color: "rgba(255,255,255,0.05)" }, horzLines: { color: "rgba(255,255,255,0.05)" } },
      timeScale: { timeVisible: true, secondsVisible: false },
    });
    chartRef.current = chart;
    const candleSeries = chart.addCandlestickSeries({
      upColor: "#16c784", downColor: "#ea3943", borderVisible: false,
      wickUpColor: "#16c784", wickDownColor: "#ea3943",
    });
    const ema21 = chart.addLineSeries({ color: "#22d3ee", lineWidth: 1, priceLineVisible: false });
    const ema50 = chart.addLineSeries({ color: "#f0b90b", lineWidth: 1, priceLineVisible: false });

    let cancelled = false;
    const load = async () => {
      const { accountId: acc, symbol: sym, timeframe: tf } = stateRef.current;
      if (!acc) return;
      try {
        const [c, ind] = await Promise.all([api.candles(acc, sym, tf), api.indicators(acc, sym, tf)]);
        if (cancelled) return;
        const bars = c.candles
          .filter((x: Candle) => x.time > 0)
          .map((x) => ({ time: Math.floor(x.time / 1000) as UTCTimestamp, open: x.open, high: x.high, low: x.low, close: x.close }));
        candleSeries.setData(bars);
        const line = (key: string) =>
          (ind[key] ?? []).map((v: number | null, i: number) =>
            v === null ? null : { time: Math.floor(c.candles[i].time / 1000) as UTCTimestamp, value: v })
            .filter((x): x is { time: UTCTimestamp; value: number } => x !== null);
        ema21.setData(line("ema21"));
        ema50.setData(line("ema50"));
        chart.timeScale().fitContent();
      } catch { /* status shown in header/market watch; chart keeps last data */ }
    };
    load();
    const iv = setInterval(load, 5000);
    const onResize = () => { if (ref.current) chart.applyOptions({ width: ref.current.clientWidth }); };
    window.addEventListener("resize", onResize);
    return () => { cancelled = true; clearInterval(iv); window.removeEventListener("resize", onResize); chart.remove(); };
  }, [accountId, symbol, timeframe]);

  return (
    <div className="glass p-3">
      <div className="flex flex-wrap items-center gap-2 pb-2">
        <select value={symbol} onChange={(e) => setSymbol(e.target.value)} className="w-36">
          {SYMBOLS.map((s) => <option key={s} value={s}>{s}</option>)}
        </select>
        <select value={timeframe} onChange={(e) => setTimeframe(e.target.value)} className="w-24">
          {TIMEFRAMES.map((t) => <option key={t} value={t}>{t}</option>)}
        </select>
        <span className="ml-auto text-[11px] text-slate-400">
          Broker feed only · EMA21 cyan · EMA50 amber · close-candle signals
        </span>
      </div>
      <div ref={ref} className="w-full" />
    </div>
  );
}
