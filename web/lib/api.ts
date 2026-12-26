/* QUANTUM API client. All trading/market calls go to the authenticated backend,
   which talks to a real MT5 gateway. Nothing here fabricates prices or fills. */
const API_BASE = process.env.NEXT_PUBLIC_API_URL ?? "/backend"; // same-origin proxy (next.config rewrites)

function token(): string {
  return typeof window !== "undefined" ? localStorage.getItem("quantum_token") ?? "" : "";
}

export async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(token() ? { Authorization: `Bearer ${token()}` } : {}),
      ...(init.headers ?? {}),
    },
  });
  if (!res.ok) {
    let detail = res.statusText;
    try { detail = (await res.json()).detail ?? detail; } catch { /* keep status text */ }
    throw new Error(`${res.status}: ${detail}`);
  }
  return (await res.json()) as T;
}

export interface Account {
  id: string; alias: string; broker_name: string; broker_server: string;
  account_login_masked: string; account_type: string; margin_mode: string;
  currency: string; leverage: number; group_name: string; trading_mode: string;
  execution_enabled: boolean; status: string; last_error: string | null;
}
export interface Quote { symbol: string; bid: number; ask: number; spread: number; data_status: string; provider: string; age_sec: number; }
export interface Candle { time: number; open: number; high: number; low: number; close: number; volume: number; }
export interface Position { id: string; account_id: string; ticket: string; symbol: string; side: string; volume: number; entry_price: number; current_price: number; sl: number; tp: number; floating_pnl: number; }
export interface OrderRow { id: string; symbol: string; side: string; order_type: string; requested_volume: number; executed_volume: number; execution_price: number | null; status: string; retcode: number | null; error_message: string | null; created_at: string | null; }
export interface AiAnalysis {
  symbol: string; timeframe: string; direction: string; score: number; confidence: number;
  market_regime: string; buy_votes: number; sell_votes: number; neutral_votes: number;
  engines: { name: string; direction: number; score: number; reason: string }[];
  explanation: string; last_closed_price: number; sl_suggestion: number | null; tp_suggestion: number | null;
}

export const api = {
  register: (email: string, password: string, full_name: string) =>
    apiFetch("/api/v1/auth/register", { method: "POST", body: JSON.stringify({ email, password, full_name }) }),
  login: async (email: string, password: string): Promise<string> => {
    const r = await apiFetch<{ access_token: string }>("/api/v1/auth/login",
      { method: "POST", body: JSON.stringify({ email, password }) });
    localStorage.setItem("quantum_token", r.access_token);
    return r.access_token;
  },
  me: () => apiFetch<{ email: string; role: string }>("/api/v1/auth/me"),
  accounts: () => apiFetch<Account[]>("/api/v1/accounts"),
  createAccount: (body: Record<string, unknown>) =>
    apiFetch<Account>("/api/v1/accounts", { method: "POST", body: JSON.stringify(body) }),
  updateAccount: (id: string, body: Record<string, unknown>) =>
    apiFetch<Account>(`/api/v1/accounts/${id}`, { method: "PATCH", body: JSON.stringify(body) }),
  connectAccount: (id: string) => apiFetch(`/api/v1/accounts/${id}/connect`, { method: "POST" }),
  accountStatus: (id: string) => apiFetch<Record<string, unknown>>(`/api/v1/accounts/${id}/status`),
  symbols: (accountId: string) => apiFetch<{ symbols: string[] }>(`/api/v1/market/symbols?account_id=${accountId}`),
  quote: (accountId: string, symbol: string) => apiFetch<Quote>(`/api/v1/market/quote/${symbol}?account_id=${accountId}`),
  candles: (accountId: string, symbol: string, tf: string) =>
    apiFetch<{ candles: Candle[] }>(`/api/v1/market/candles/${symbol}?account_id=${accountId}&timeframe=${tf}&limit=300`),
  indicators: (accountId: string, symbol: string, tf: string) =>
    apiFetch<Record<string, (number | null)[]>>(`/api/v1/market/indicators/${symbol}?account_id=${accountId}&timeframe=${tf}&limit=300`),
  placeOrder: (body: Record<string, unknown>) =>
    apiFetch<OrderRow>("/api/v1/trading/orders", { method: "POST", body: JSON.stringify(body) }),
  orders: (accountId: string) => apiFetch<OrderRow[]>(`/api/v1/trading/orders?account_id=${accountId}&limit=50`),
  positions: (accountId: string) => apiFetch<Position[]>(`/api/v1/trading/positions?account_id=${accountId}`),
  closePosition: (id: string) => apiFetch(`/api/v1/trading/positions/${id}/close`, { method: "POST" }),
  modifyPosition: (id: string, sl: number, tp: number) =>
    apiFetch(`/api/v1/trading/positions/${id}/modify`, { method: "POST", body: JSON.stringify({ sl, tp }) }),
  aiAnalysis: (accountId: string, symbol: string, tf: string) =>
    apiFetch<AiAnalysis>(`/api/v1/ai/analysis?account_id=${accountId}&symbol=${symbol}&timeframe=${tf}`),
  riskSettings: (accountId: string) => apiFetch<Record<string, unknown>>(`/api/v1/risk/settings?account_id=${accountId}`),
  updateRisk: (accountId: string, body: Record<string, unknown>) =>
    apiFetch(`/api/v1/risk/settings?account_id=${accountId}`, { method: "PUT", body: JSON.stringify(body) }),
  riskStatus: (accountId: string) => apiFetch<Record<string, unknown>>(`/api/v1/risk/status?account_id=${accountId}`),
  automation: (action: string, accountId: string) =>
    apiFetch(`/api/v1/automation/${action}`, { method: "POST", body: JSON.stringify({ account_id: accountId, action }) }),
  performance: (accountId: string) => apiFetch<Record<string, unknown>>(`/api/v1/analytics/performance?account_id=${accountId}`),
};
