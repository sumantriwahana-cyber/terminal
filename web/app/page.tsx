"use client";
import { useCallback, useEffect, useState } from "react";
import ChartPanel from "../components/ChartPanel";
import { AiPanel, MarketWatch, PositionsPanel, RiskAutomationPanel, TradePanel } from "../components/Panels";
import { api } from "../lib/api";
import { useQuantum } from "../lib/store";

const err = (e: unknown) => (e instanceof Error ? e.message : String(e));

export default function Home() {
  const { token, setToken, userEmail, setUser, accounts, setAccounts, accountId, selectAccount } = useQuantum();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [isRegister, setIsRegister] = useState(false);
  const [authMsg, setAuthMsg] = useState("");
  const [refreshKey, setRefreshKey] = useState(0);
  // new account form
  const [alias, setAlias] = useState("MT5 Demo");
  const [broker, setBroker] = useState("Headway");
  const [gatewayUrl, setGatewayUrl] = useState("http://127.0.0.1:8765");
  const [gatewayToken, setGatewayToken] = useState("");
  const [accountType, setAccountType] = useState<"DEMO" | "REAL">("DEMO");
  const [connectMsg, setConnectMsg] = useState("");

  const loadAccounts = useCallback(async () => {
    try { setAccounts(await api.accounts()); } catch { /* handled by auth flow */ }
  }, [setAccounts]);

  useEffect(() => {
    const t = localStorage.getItem("quantum_token");
    if (t) {
      setToken(t);
      api.me().then((me) => { setUser(me.email); loadAccounts(); }).catch(() => { localStorage.removeItem("quantum_token"); setToken(""); });
    }
  }, [setToken, setUser, loadAccounts]);

  const submitAuth = async () => {
    setAuthMsg("");
    try {
      if (isRegister) await api.register(email, password, name);
      const t = await api.login(email, password);
      setToken(t);
      const me = await api.me();
      setUser(me.email);
      loadAccounts();
    } catch (e) { setAuthMsg(err(e)); }
  };

  const createAndConnect = async () => {
    setConnectMsg("");
    try {
      const acc = await api.createAccount({
        alias, broker_name: broker, gateway_url: gatewayUrl, gateway_token: gatewayToken,
        account_type: accountType, margin_mode: "HEDGING", trading_mode: "MANUAL",
      });
      selectAccount(acc.id);
      await loadAccounts();
      try {
        const r = await api.connectAccount(acc.id) as { status?: string };
        setConnectMsg(`Connect result: ${r.status ?? "see account status"}. If BROKER_UNAVAILABLE, start the MT5 gateway on the Windows host (backend/mt5_gateway) — nothing is faked.`);
      } catch (e) { setConnectMsg(`Gateway unreachable (NOT CONNECTED): ${err(e)}`); }
      await loadAccounts();
    } catch (e) { setConnectMsg(err(e)); }
  };

  if (!token) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-[radial-gradient(ellipse_at_top,#0e2a3f,#060b14_60%)] p-4">
        <div className="glass w-full max-w-md p-6">
          <h1 className="text-center text-xl font-black tracking-wide">QUANTUM AI</h1>
          <p className="mt-1 text-center text-xs text-slate-400">BROKER TRADING TERMINAL · LEVEL 5<br/>One Terminal. Multiple Brokers. Intelligent Trading.</p>
          <div className="mt-5 space-y-3">
            {isRegister && <input placeholder="Full name" value={name} onChange={(e) => setName(e.target.value)} />}
            <input placeholder="Email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
            <input placeholder="Password (min 10 chars)" type="password" value={password} onChange={(e) => setPassword(e.target.value)} />
            <button onClick={submitAuth} className="w-full rounded-lg bg-qaccent py-2.5 font-bold text-black">
              {isRegister ? "Create Account" : "Sign In"}
            </button>
            <button onClick={() => setIsRegister(!isRegister)} className="w-full text-xs text-slate-400 underline">
              {isRegister ? "Already have an account? Sign in" : "New trader? Register"}
            </button>
            {authMsg && <p className="text-center text-xs text-red-300">{authMsg}</p>}
          </div>
          <p className="mt-4 text-center text-[10px] text-slate-500">Live trading requires a real MT5 gateway connection. No demo prices are presented as live.</p>
        </div>
      </main>
    );
  }

  const selected = accounts.find((a) => a.id === accountId);

  return (
    <main className="mx-auto max-w-[1600px] p-3">
      <header className="glass flex flex-wrap items-center gap-3 px-4 py-3">
        <div>
          <div className="text-base font-black tracking-wide">QUANTUM AI <span className="text-qaccent">TERMINAL</span></div>
          <div className="text-[10px] text-slate-400">One Terminal. Multiple Brokers. Intelligent Trading.</div>
        </div>
        <div className="ml-auto flex items-center gap-2 text-xs">
          <span className="text-slate-400">{userEmail}</span>
          <span className={`rounded-full px-2 py-0.5 font-bold ${selected?.status === "CONNECTED" ? "bg-qbuy text-black" : "bg-white/10 text-slate-300"}`}>
            {selected ? selected.status : "NO ACCOUNT"}
          </span>
          <button onClick={() => { localStorage.removeItem("quantum_token"); setToken(""); }} className="rounded bg-white/10 px-2 py-1">Logout</button>
        </div>
      </header>

      <section className="glass mt-3 p-3">
        <div className="flex flex-wrap items-end gap-2">
          <label className="text-[11px] text-slate-400">Broker Account
            <select value={accountId} onChange={(e) => selectAccount(e.target.value)} className="mt-1 w-56">
              {accounts.length === 0 && <option value="">No accounts — add below</option>}
              {accounts.map((a) => <option key={a.id} value={a.id}>{a.alias} · {a.account_type} · {a.status}</option>)}
            </select>
          </label>
          <button onClick={async () => { if (accountId) { try { await api.connectAccount(accountId); } catch (e) { setConnectMsg(err(e)); } loadAccounts(); } }} className="rounded-lg bg-qbuy px-3 py-2 text-xs font-bold text-black">Connect</button>
          <button onClick={loadAccounts} className="rounded-lg bg-white/10 px-3 py-2 text-xs">Refresh</button>
          {selected && <span className="text-[11px] text-slate-400">{selected.broker_name} · {selected.margin_mode} · {selected.trading_mode} · {selected.currency}</span>}
        </div>
        <details className="mt-3">
          <summary className="cursor-pointer text-xs text-qaccent">Add broker account (MT5 gateway)</summary>
          <div className="mt-2 grid grid-cols-2 gap-2 md:grid-cols-4">
            <input placeholder="Alias" value={alias} onChange={(e) => setAlias(e.target.value)} />
            <input placeholder="Broker (Headway/Exness/IC Markets…)" value={broker} onChange={(e) => setBroker(e.target.value)} />
            <input placeholder="Gateway URL e.g. http://VPS:8765" value={gatewayUrl} onChange={(e) => setGatewayUrl(e.target.value)} />
            <input placeholder="Gateway token (stored encrypted server-side)" type="password" value={gatewayToken} onChange={(e) => setGatewayToken(e.target.value)} />
            <select value={accountType} onChange={(e) => setAccountType(e.target.value as "DEMO" | "REAL")}>
              <option value="DEMO">DEMO</option><option value="REAL">REAL</option>
            </select>
            <button onClick={createAndConnect} className="rounded-lg bg-qaccent py-1.5 text-xs font-bold text-black">Add + Connect</button>
          </div>
          {connectMsg && <p className="mt-2 text-[12px] text-amber-200">{connectMsg}</p>}
        </details>
      </section>

      <div className="mt-3 grid grid-cols-1 gap-3 xl:grid-cols-[1fr_360px]">
        <div className="space-y-3">
          <ChartPanel />
          <PositionsPanel refreshKey={refreshKey} />
        </div>
        <div className="space-y-3">
          <MarketWatch />
          <TradePanel onDone={() => setRefreshKey((k) => k + 1)} />
          <AiPanel />
          <RiskAutomationPanel />
        </div>
      </div>

      <footer className="mt-3 px-1 text-center text-[10px] text-slate-500">
        Broker-confirmed execution only · Risk engine has veto over manual, AI and auto orders · Signal scores are not profit probabilities · No profit guarantees
      </footer>
    </main>
  );
}
