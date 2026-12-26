"use client";
import { useCallback, useEffect, useState } from "react";
import { api, type Account, type AiAnalysis, type OrderRow, type Position, type Quote } from "../lib/api";
import { useQuantum } from "../lib/store";

const err = (e: unknown) => (e instanceof Error ? e.message : String(e));

export function MarketWatch() {
  const { accountId, symbol, setSymbol } = useQuantum();
  const [quote, setQuote] = useState<Quote | null>(null);
  const [status, setStatus] = useState<string>("—");
  useEffect(() => {
    if (!accountId) return;
    let stop = false;
    const tick = async () => {
      try {
        const q = await api.quote(accountId, symbol);
        if (!stop) { setQuote(q); setStatus(`${q.data_status} · ${q.provider}`); }
      } catch (e) { if (!stop) { setQuote(null); setStatus(`UNAVAILABLE — ${err(e)}`); } }
    };
    tick();
    const iv = setInterval(tick, 3000);
    return () => { stop = true; clearInterval(iv); };
  }, [accountId, symbol]);
  return (
    <div className="glass p-3">
      <h3 className="text-xs font-semibold tracking-widest text-slate-400">MARKET WATCH</h3>
      <select value={symbol} onChange={(e) => setSymbol(e.target.value)} className="mt-2">
        {["EURUSD","GBPUSD","USDJPY","AUDUSD","USDCAD","USDCHF","XAUUSD","BTCUSDT","ETHUSDT"].map((s) => <option key={s}>{s}</option>)}
      </select>
      {quote ? (
        <div className="mt-3 space-y-1 text-sm">
          <div className="flex justify-between"><span className="text-slate-400">Bid</span><span className="font-mono text-qsell">{quote.bid.toFixed(5)}</span></div>
          <div className="flex justify-between"><span className="text-slate-400">Ask</span><span className="font-mono text-qbuy">{quote.ask.toFixed(5)}</span></div>
          <div className="flex justify-between"><span className="text-slate-400">Spread</span><span className="font-mono">{quote.spread.toFixed(5)}</span></div>
          <div className="text-[11px] text-slate-500">{status} · age {quote.age_sec.toFixed(1)}s</div>
        </div>
      ) : <p className="mt-3 text-xs text-amber-300">{status}<br/>Connect an MT5 account to see live prices. No prices are fabricated.</p>}
    </div>
  );
}

export function TradePanel({ onDone }: { onDone: () => void }) {
  const { accountId, symbol } = useQuantum();
  const [side, setSide] = useState<"BUY" | "SELL">("BUY");
  const [volume, setVolume] = useState("0.01");
  const [sl, setSl] = useState("");
  const [tp, setTp] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    if (!accountId) { setMsg("Select an account first."); return; }
    setBusy(true); setMsg("");
    try {
      const order = await api.placeOrder({
        account_id: accountId, symbol, side, order_type: "MARKET",
        volume: parseFloat(volume) || 0,
        sl: parseFloat(sl) || 0, tp: parseFloat(tp) || 0,
        idempotency_key: `web-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`,
        source: "MANUAL",
      });
      setMsg(`Broker status: ${order.status}${order.error_message ? " — " + order.error_message : ""}${order.execution_price ? ` @ ${order.execution_price}` : ""}`);
      onDone();
    } catch (e) { setMsg(`Error: ${err(e)}`); }
    finally { setBusy(false); }
  };
  return (
    <div className="glass p-3">
      <h3 className="text-xs font-semibold tracking-widest text-slate-400">MANUAL TRADE · {symbol}</h3>
      <div className="mt-2 grid grid-cols-2 gap-2">
        <button disabled={busy} onClick={() => setSide("BUY")} className={`rounded-lg py-2 text-sm font-bold ${side === "BUY" ? "bg-qbuy text-black" : "bg-white/10"}`}>BUY</button>
        <button disabled={busy} onClick={() => setSide("SELL")} className={`rounded-lg py-2 text-sm font-bold ${side === "SELL" ? "bg-qsell text-white" : "bg-white/10"}`}>SELL</button>
      </div>
      <div className="mt-2 space-y-2">
        <label className="block text-[11px] text-slate-400">Volume (lots)<input type="number" step="0.01" value={volume} onChange={(e) => setVolume(e.target.value)} /></label>
        <label className="block text-[11px] text-slate-400">Stop Loss (0 = none, risk engine may block)<input type="number" step="0.00001" value={sl} onChange={(e) => setSl(e.target.value)} /></label>
        <label className="block text-[11px] text-slate-400">Take Profit<input type="number" step="0.00001" value={tp} onChange={(e) => setTp(e.target.value)} /></label>
      </div>
      <button disabled={busy} onClick={submit} className="mt-3 w-full rounded-lg bg-qaccent py-2 text-sm font-bold text-black disabled:opacity-40">
        {busy ? "Submitting to broker…" : `Send ${side} Order`}
      </button>
      {msg && <p className="mt-2 text-[12px] leading-snug text-slate-300">{msg}</p>}
      <p className="mt-1 text-[10px] text-slate-500">Shown only after risk-engine check + broker response. REJECTED/UNKNOWN are reported honestly.</p>
    </div>
  );
}

export function PositionsPanel({ refreshKey }: { refreshKey: number }) {
  const { accountId } = useQuantum();
  const [positions, setPositions] = useState<Position[]>([]);
  const [orders, setOrders] = useState<OrderRow[]>([]);
  const [msg, setMsg] = useState("");
  const load = useCallback(async () => {
    if (!accountId) return;
    try {
      const [p, o] = await Promise.all([api.positions(accountId), api.orders(accountId)]);
      setPositions(p); setOrders(o);
    } catch (e) { setMsg(err(e)); }
  }, [accountId]);
  useEffect(() => { load(); const iv = setInterval(load, 8000); return () => clearInterval(iv); }, [load, refreshKey]);
  const act = async (fn: () => Promise<unknown>, label: string) => {
    try { await fn(); setMsg(`${label} confirmed by broker.`); } catch (e) { setMsg(`${label} failed: ${err(e)}`); }
    load();
  };
  return (
    <div className="glass p-3">
      <div className="flex items-center justify-between">
        <h3 className="text-xs font-semibold tracking-widest text-slate-400">POSITIONS & ORDERS</h3>
        <button onClick={load} className="rounded bg-white/10 px-2 py-1 text-[11px]">Refresh from broker</button>
      </div>
      {msg && <p className="mt-1 text-[12px] text-slate-300">{msg}</p>}
      {positions.length === 0 ? <p className="mt-2 text-xs text-slate-500">No open positions (broker-synced).</p> : (
        <div className="mt-2 space-y-2">
          {positions.map((p) => (
            <div key={p.id} className="rounded-lg bg-black/30 p-2 text-[12px]">
              <div className="flex justify-between font-mono">
                <span>{p.symbol} {p.side} {p.volume}</span>
                <span className={p.floating_pnl >= 0 ? "text-qbuy" : "text-qsell"}>{p.floating_pnl.toFixed(2)}</span>
              </div>
              <div className="text-slate-400">Entry {p.entry_price} · SL {p.sl} · TP {p.tp} · #{p.ticket}</div>
              <div className="mt-1 flex gap-1">
                <button onClick={() => act(() => api.closePosition(p.id), "Close")} className="rounded bg-qsell px-2 py-1 text-[11px] font-bold">Close</button>
                <button onClick={() => act(() => api.modifyPosition(p.id, p.sl, p.tp), "Modify")} className="rounded bg-white/10 px-2 py-1 text-[11px]">Modify SL/TP</button>
              </div>
            </div>
          ))}
        </div>
      )}
      {orders.length > 0 && (
        <div className="mt-3 border-t border-white/10 pt-2">
          <h4 className="text-[11px] text-slate-400">RECENT ORDERS</h4>
          {orders.slice(0, 6).map((o) => (
            <div key={o.id} className="flex justify-between py-0.5 font-mono text-[11px]">
              <span>{o.symbol} {o.side} {o.requested_volume}</span>
              <span className={o.status === "FILLED" ? "text-qbuy" : o.status === "REJECTED" ? "text-qsell" : "text-amber-300"}>{o.status}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function AiPanel() {
  const { accountId, symbol, timeframe } = useQuantum();
  const [analysis, setAnalysis] = useState<AiAnalysis | null>(null);
  const [msg, setMsg] = useState("");
  const run = async () => {
    if (!accountId) { setMsg("Select an account first."); return; }
    setMsg("Analyzing closed candles…");
    try { setAnalysis(await api.aiAnalysis(accountId, symbol, timeframe)); setMsg(""); }
    catch (e) { setMsg(err(e)); }
  };
  const dirColor = (d: string) => d.includes("BUY") ? "text-qbuy" : d.includes("SELL") ? "text-qsell" : "text-slate-300";
  return (
    <div className="glass p-3">
      <div className="flex items-center justify-between">
        <h3 className="text-xs font-semibold tracking-widest text-slate-400">QUANTUM AI · 6 ENGINES</h3>
        <button onClick={run} className="rounded bg-qaccent px-2 py-1 text-[11px] font-bold text-black">Run Analysis</button>
      </div>
      {msg && <p className="mt-2 text-[12px] text-amber-200">{msg}</p>}
      {analysis ? (
        <div className="mt-2">
          <div className="flex items-baseline gap-3">
            <span className={`text-xl font-black ${dirColor(analysis.direction)}`}>{analysis.direction}</span>
            <span className="text-xs text-slate-400">score {analysis.score.toFixed(2)} · regime {analysis.market_regime}</span>
          </div>
          <div className="mt-1 text-[11px] text-slate-400">Votes buy {analysis.buy_votes} / sell {analysis.sell_votes} / neutral {analysis.neutral_votes} · last closed {analysis.last_closed_price}</div>
          <div className="mt-2 space-y-1">
            {analysis.engines.map((e) => (
              <div key={e.name} className="flex justify-between text-[11px]">
                <span className="font-mono">{e.name}</span>
                <span className={e.direction > 0 ? "text-qbuy" : e.direction < 0 ? "text-qsell" : "text-slate-500"}>{e.direction > 0 ? "BUY" : e.direction < 0 ? "SELL" : "NEUTRAL"} {e.score.toFixed(2)}</span>
              </div>
            ))}
          </div>
          <p className="mt-2 text-[12px] leading-snug text-slate-300">{analysis.explanation}</p>
          <p className="mt-1 text-[10px] text-slate-500">Score = weighted engine agreement, NOT a profit probability. Signals need risk-engine approval to execute.</p>
        </div>
      ) : <p className="mt-2 text-xs text-slate-500">Run analysis on closed broker candles. AI never overrides the risk engine.</p>}
    </div>
  );
}

export function RiskAutomationPanel() {
  const { accountId, accounts, selectAccount } = useQuantum();
  const [risk, setRisk] = useState<Record<string, unknown> | null>(null);
  const [status, setStatus] = useState<Record<string, unknown> | null>(null);
  const [perf, setPerf] = useState<Record<string, unknown> | null>(null);
  const [msg, setMsg] = useState("");
  const load = useCallback(async () => {
    if (!accountId) return;
    try {
      const [r, s, p] = await Promise.all([api.riskSettings(accountId), api.riskStatus(accountId), api.performance(accountId)]);
      setRisk(r); setStatus(s); setPerf(p);
    } catch (e) { setMsg(err(e)); }
  }, [accountId]);
  useEffect(() => { load(); }, [load]);
  const auto = async (action: string) => {
    try { const r = await api.automation(action, accountId) as Record<string, unknown>; setMsg(`${action}: ${JSON.stringify(r)}`); }
    catch (e) { setMsg(`${action} failed: ${err(e)}`); }
    load();
  };
  const num = (v: unknown) => (typeof v === "number" ? v.toFixed(2) : "—");
  return (
    <div className="space-y-3">
      <div className="glass p-3">
        <h3 className="text-xs font-semibold tracking-widest text-slate-400">RISK ENGINE (INDEPENDENT)</h3>
        {status ? (
          <div className="mt-2 text-[12px] space-y-1">
            <div className="flex justify-between"><span>Entries allowed</span><span className={status.entries_allowed ? "text-qbuy" : "text-qsell"}>{String(status.entries_allowed)}</span></div>
            <div className="flex justify-between"><span>Connection</span><span>{String(status.connection_status)}</span></div>
            <div className="flex justify-between"><span>Equity</span><span className="font-mono">{num(status.equity)}</span></div>
            <div className="flex justify-between"><span>Margin level %</span><span className="font-mono">{num(status.margin_level)}</span></div>
            {status.blocked_reason ? <p className="text-amber-300">{String(status.blocked_reason)}</p> : null}
          </div>
        ) : <p className="mt-2 text-xs text-slate-500">No account selected.</p>}
        {risk && (
          <div className="mt-2 space-y-2 text-[11px] text-slate-400">
            <label>Risk per trade %<input type="number" step="0.1" defaultValue={String(risk.risk_per_trade_pct ?? 1)} id="risk-pct" /></label>
            <label>Max daily loss %<input type="number" step="0.1" defaultValue={String(risk.max_daily_loss_pct ?? 3)} id="risk-dd" /></label>
            <button className="w-full rounded-lg bg-white/10 py-1.5 text-[12px]" onClick={async () => {
              const pct = parseFloat((document.getElementById("risk-pct") as HTMLInputElement)?.value ?? "1");
              const dd = parseFloat((document.getElementById("risk-dd") as HTMLInputElement)?.value ?? "3");
              try { await api.updateRisk(accountId, { risk_per_trade_pct: pct, max_daily_loss_pct: dd }); setMsg("Risk settings saved."); load(); }
              catch (e) { setMsg(err(e)); }
            }}>Save Risk Settings</button>
          </div>
        )}
      </div>
      <div className="glass p-3">
        <h3 className="text-xs font-semibold tracking-widest text-slate-400">AUTOMATION (FULL AUTO = EXPLICIT)</h3>
        <div className="mt-2 grid grid-cols-2 gap-2">
          <button onClick={() => auto("start")} className="rounded-lg bg-qbuy py-1.5 text-[12px] font-bold text-black">Start</button>
          <button onClick={() => auto("pause")} className="rounded-lg bg-white/10 py-1.5 text-[12px]">Pause</button>
          <button onClick={() => auto("resume")} className="rounded-lg bg-white/10 py-1.5 text-[12px]">Resume</button>
          <button onClick={() => auto("stop")} className="rounded-lg bg-white/10 py-1.5 text-[12px]">Stop</button>
          <button onClick={() => auto("emergency-stop")} className="col-span-2 rounded-lg bg-qsell py-1.5 text-[12px] font-bold">EMERGENCY STOP</button>
        </div>
        <div className="mt-2">
          <label className="text-[11px] text-slate-400">Account trading mode
            <select defaultValue={accounts.find((a: Account) => a.id === accountId)?.trading_mode ?? "MANUAL"} onChange={async (e) => {
              try { await api.updateAccount(accountId, { trading_mode: e.target.value }); setMsg(`Trading mode updated to ${e.target.value} (saved).`); }
              catch (err) { setMsg(`Mode update failed: ${err}`); }
            }}>
              {["MANUAL","AI_SIGNAL_ONLY","SEMI_AUTO","FULL_AUTO"].map((m) => <option key={m}>{m}</option>)}
            </select>
          </label>
        </div>
        {msg && <p className="mt-2 text-[11px] text-slate-300">{msg}</p>}
      </div>
      <div className="glass p-3">
        <h3 className="text-xs font-semibold tracking-widest text-slate-400">PERFORMANCE (CLOSED DEALS)</h3>
        {perf ? (
          <div className="mt-2 grid grid-cols-3 gap-2 text-center text-[12px]">
            <div><div className="font-mono text-base">{String(perf.total_trades ?? 0)}</div><div className="text-slate-500">Trades</div></div>
            <div><div className="font-mono text-base">{num(perf.win_rate)}</div><div className="text-slate-500">Win rate</div></div>
            <div><div className="font-mono text-base">{num(perf.profit_factor)}</div><div className="text-slate-500">PF</div></div>
            <div><div className="font-mono text-base">{num(perf.net_profit)}</div><div className="text-slate-500">Net P/L</div></div>
            <div><div className="font-mono text-base">{num(perf.max_drawdown)}</div><div className="text-slate-500">Max DD</div></div>
            <div><div className="font-mono text-base">{num(perf.sharpe)}</div><div className="text-slate-500">Sharpe/trade</div></div>
          </div>
        ) : <p className="mt-2 text-xs text-slate-500">No closed-deal history yet.</p>}
      </div>
    </div>
  );
}
