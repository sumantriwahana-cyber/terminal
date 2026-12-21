'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '@/lib/client/api';
import { useTerminalStore } from '@/stores/terminal';
import { useAuth } from '@/components/providers';
import { Badge, EmptyState, ErrorState, Field, Spinner, toast } from '@/components/ui/primitives';
import { getSymbol } from '@/lib/market/catalog';

interface BacktestResponse {
  result: {
    metrics: Record<string, number | null>;
    trades: Array<{ id: number; direction: string; entryTime: number; entryPrice: number; exitPrice: number; pnl: number; rMultiple: number; exitReason: string; bars: number }>;
    equityCurve: Array<{ time: number; equity: number; drawdownPercent: number }>;
    warnings: string[];
    candleCount: number;
    config: Record<string, unknown>;
  };
  walkForward: { segments: Array<{ label: string; inSampleTrades: number; outOfSampleTrades: number; inSampleNetProfit: number; outOfSampleNetProfit: number; bestStop: number; bestTarget: number }>; combinedOutOfSampleNetProfit: number; note: string } | null;
  monteCarlo: { medianNetProfit: number; percentile5: number; percentile95: number; ruinProbability: number; worstDrawdownMedian: number; note: string } | null;
  data: { status: string; source: string; candles: number; warnings: string[] };
  methodology: string[];
}

const RULE_OPTIONS = [
  { value: 'ema-cross-up', label: 'EMA 20/50 cross up' },
  { value: 'ema-cross-down', label: 'EMA 20/50 cross down' },
  { value: 'macd-cross-up', label: 'MACD cross up' },
  { value: 'macd-cross-down', label: 'MACD cross down' },
  { value: 'supertrend-up', label: 'Supertrend flip up' },
  { value: 'supertrend-down', label: 'Supertrend flip down' },
  { value: 'structure-bullish', label: 'BOS bullish' },
  { value: 'structure-bearish', label: 'BOS bearish' },
  { value: 'rsi-below', label: 'RSI below value' },
  { value: 'rsi-above', label: 'RSI above value' },
  { value: 'price-above-ema', label: 'Price above EMA20 (filter)' },
  { value: 'price-below-ema', label: 'Price below EMA20 (filter)' },
];

export function BacktestPanel() {
  const { symbol, timeframe } = useTerminalStore();
  const { session } = useAuth();
  const meta = getSymbol(symbol);
  const [mode, setMode] = useState<'run' | 'walk-forward' | 'monte-carlo'>('run');
  const [rules, setRules] = useState<string[]>(['ema-cross-up', 'rsi-above']);
  const [direction, setDirection] = useState<'long' | 'short' | 'both'>('both');
  const [entryMode, setEntryMode] = useState<'all' | 'any'>('all');
  const [stop, setStop] = useState(1.8);
  const [target, setTarget] = useState(3);
  const [risk, setRisk] = useState(1);
  const [spread, setSpread] = useState(2);
  const [commission, setCommission] = useState(0);
  const [rsiValue, setRsiValue] = useState(55);

  const run = useMutation({
    mutationFn: () =>
      api.post<BacktestResponse>('/api/backtest', {
        mode,
        symbol,
        timeframe,
        limit: 1500,
        config: {
          direction,
          entryMode,
          entryRules: rules.map((type) => ({ type, value: type.startsWith('rsi') ? rsiValue : undefined })),
          stopAtrMultiple: stop,
          targetAtrMultiple: target,
          riskPercent: risk,
          spreadPoints: spread,
          commissionPerTrade: commission,
          pointSize: meta?.tickSize ?? 0.00001,
          initialBalance: 10000,
        },
      }),
    onError: (err: Error) => toast(err.message, 'error'),
  });

  if (!session?.authenticated) {
    return <EmptyState title="Strategy tester requires an account" hint="Backtests run server-side against provider history with spread, slippage and commission applied." action={<a className="q-btn mt-2" href="/login">Sign in</a>} />;
  }

  const data = run.data;
  const metrics = data?.result.metrics;

  return (
    <div className="q-scroll h-full p-2 text-[11px]">
      <div className="grid grid-cols-1 gap-2 lg:grid-cols-[280px_1fr]">
        <div className="space-y-1.5 rounded-lg border border-[#252d3a] p-2">
          <p className="text-[10px] uppercase tracking-wider text-slate-500">Strategy · {symbol} {timeframe}</p>
          <div className="grid grid-cols-2 gap-1">
            <Field label="Direction">
              <select className="q-input px-1.5 py-1 text-[10.5px]" value={direction} onChange={(e) => setDirection(e.target.value as 'long' | 'short' | 'both')}>
                <option value="both">Both</option>
                <option value="long">Long only</option>
                <option value="short">Short only</option>
              </select>
            </Field>
            <Field label="Rule mode">
              <select className="q-input px-1.5 py-1 text-[10.5px]" value={entryMode} onChange={(e) => setEntryMode(e.target.value as 'all' | 'any')}>
                <option value="all">All must pass</option>
                <option value="any">Any passes</option>
              </select>
            </Field>
            <Field label="Stop × ATR"><input type="number" step={0.1} className="q-input px-1.5 py-1 text-[10.5px]" value={stop} onChange={(e) => setStop(Number(e.target.value))} /></Field>
            <Field label="Target × ATR"><input type="number" step={0.1} className="q-input px-1.5 py-1 text-[10.5px]" value={target} onChange={(e) => setTarget(Number(e.target.value))} /></Field>
            <Field label="Risk %"><input type="number" step={0.1} className="q-input px-1.5 py-1 text-[10.5px]" value={risk} onChange={(e) => setRisk(Number(e.target.value))} /></Field>
            <Field label="Spread (points)"><input type="number" className="q-input px-1.5 py-1 text-[10.5px]" value={spread} onChange={(e) => setSpread(Number(e.target.value))} /></Field>
            <Field label="Commission"><input type="number" className="q-input px-1.5 py-1 text-[10.5px]" value={commission} onChange={(e) => setCommission(Number(e.target.value))} /></Field>
            <Field label="RSI value"><input type="number" className="q-input px-1.5 py-1 text-[10.5px]" value={rsiValue} onChange={(e) => setRsiValue(Number(e.target.value))} /></Field>
          </div>
          <div>
            <p className="mb-1 text-[10px] uppercase tracking-wider text-slate-500">Entry rules</p>
            <div className="flex flex-wrap gap-1">
              {RULE_OPTIONS.map((rule) => (
                <button
                  key={rule.value}
                  type="button"
                  className={`q-btn px-1.5 py-0.5 text-[9.5px] ${rules.includes(rule.value) ? 'border-cyan-500/60 text-cyan-200' : ''}`}
                  onClick={() => setRules((prev) => (prev.includes(rule.value) ? prev.filter((r) => r !== rule.value) : [...prev, rule.value]))}
                >
                  {rule.label}
                </button>
              ))}
            </div>
          </div>
          <div className="flex gap-1">
            <select className="q-input px-1.5 py-1 text-[10.5px]" value={mode} onChange={(e) => setMode(e.target.value as typeof mode)}>
              <option value="run">Backtest</option>
              <option value="walk-forward">Walk-forward</option>
              <option value="monte-carlo">Monte Carlo</option>
            </select>
            <button type="button" className="q-btn q-btn-primary flex-1 justify-center" disabled={run.isPending || !rules.length} onClick={() => run.mutate()}>
              {run.isPending ? 'Running…' : 'Run'}
            </button>
          </div>
          <p className="text-[9px] leading-relaxed text-slate-600">
            Entry on the next bar open, stop/target checked afterwards, stop assumed first when both are hit.
          </p>
        </div>

        <div className="space-y-2">
          {!data && !run.isPending && (
            <EmptyState title="No backtest yet" hint="Configure a strategy on the left and run it against provider history." />
          )}
          {run.isPending && <Spinner label="Running backtest on server…" />}
          {data && metrics && (
            <>
              <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                <Metric label="Net profit" value={String(metrics.netProfit)} tone={Number(metrics.netProfit) >= 0 ? 'bull' : 'bear'} />
                <Metric label="Profit factor" value={metrics.profitFactor === null ? '∞' : String(metrics.profitFactor)} />
                <Metric label="Win rate" value={metrics.winRate === null ? '—' : `${metrics.winRate}%`} />
                <Metric label="Max DD" value={`${metrics.maxDrawdownPercent}%`} tone="bear" />
                <Metric label="Trades" value={String(metrics.totalTrades)} />
                <Metric label="Expectancy" value={String(metrics.expectancy)} />
                <Metric label="Sharpe" value={metrics.sharpe === null ? '—' : String(metrics.sharpe)} />
                <Metric label="Sortino" value={metrics.sortino === null ? '—' : String(metrics.sortino)} />
              </div>

              {data.result.equityCurve.length > 2 && <EquityCurve points={data.result.equityCurve} />}

              {data.walkForward && (
                <div className="rounded-lg border border-[#252d3a] p-2">
                  <p className="mb-1 text-[10px] uppercase tracking-wider text-slate-500">Walk-forward</p>
                  <table className="q-table">
                    <thead><tr><th>Segment</th><th>IS trades</th><th>IS P/L</th><th>OOS trades</th><th>OOS P/L</th><th>Best stop/target</th></tr></thead>
                    <tbody>
                      {data.walkForward.segments.map((s) => (
                        <tr key={s.label}>
                          <td>{s.label}</td>
                          <td>{s.inSampleTrades}</td>
                          <td className={s.inSampleNetProfit >= 0 ? 'q-bull' : 'q-bear'}>{s.inSampleNetProfit}</td>
                          <td>{s.outOfSampleTrades}</td>
                          <td className={s.outOfSampleNetProfit >= 0 ? 'q-bull' : 'q-bear'}>{s.outOfSampleNetProfit}</td>
                          <td className="q-mono">{s.bestStop}/{s.bestTarget}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <p className="mt-1 text-[9.5px] text-slate-500">{data.walkForward.note}</p>
                </div>
              )}

              {data.monteCarlo && (
                <div className="rounded-lg border border-[#252d3a] p-2 text-[10.5px]">
                  <p className="mb-1 text-[10px] uppercase tracking-wider text-slate-500">Monte Carlo (trade resampling)</p>
                  <div className="grid grid-cols-2 gap-1 sm:grid-cols-4">
                    <Metric label="Median P/L" value={String(data.monteCarlo.medianNetProfit)} />
                    <Metric label="5th pct" value={String(data.monteCarlo.percentile5)} tone="bear" />
                    <Metric label="95th pct" value={String(data.monteCarlo.percentile95)} tone="bull" />
                    <Metric label="Ruin risk" value={`${data.monteCarlo.ruinProbability}%`} />
                  </div>
                  <p className="mt-1 text-[9.5px] text-slate-500">{data.monteCarlo.note}</p>
                </div>
              )}

              <div className="rounded-lg border border-[#252d3a]">
                <div className="q-scroll max-h-52">
                  <table className="q-table">
                    <thead><tr><th>#</th><th>Dir</th><th>Entry</th><th>Exit</th><th>P/L</th><th>R</th><th>Reason</th><th>Bars</th></tr></thead>
                    <tbody>
                      {data.result.trades.slice(-80).reverse().map((t) => (
                        <tr key={t.id}>
                          <td className="text-slate-500">{t.id}</td>
                          <td className={t.direction === 'long' ? 'q-bull' : 'q-bear'}>{t.direction}</td>
                          <td className="q-mono">{t.entryPrice.toFixed(4)}</td>
                          <td className="q-mono">{t.exitPrice.toFixed(4)}</td>
                          <td className={`q-mono ${t.pnl >= 0 ? 'q-bull' : 'q-bear'}`}>{t.pnl.toFixed(2)}</td>
                          <td className="q-mono">{t.rMultiple}</td>
                          <td className="text-slate-500">{t.exitReason}</td>
                          <td className="text-slate-500">{t.bars}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="rounded border border-[#252d3a] p-2 text-[9.5px] leading-relaxed text-slate-500">
                <p>Data: {data.data.status} via {data.data.source} · {data.data.candles} candles</p>
                {data.result.warnings.map((w, i) => <p key={i} className="text-amber-300/80">{w}</p>)}
                {data.methodology.map((m, i) => <p key={i}>• {m}</p>)}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function Metric({ label, value, tone }: { label: string; value: string; tone?: 'bull' | 'bear' }) {
  return (
    <div className="rounded border border-[#252d3a] px-2 py-1">
      <p className="text-[9px] uppercase tracking-wider text-slate-500">{label}</p>
      <p className={`q-mono text-[12px] ${tone === 'bull' ? 'q-bull' : tone === 'bear' ? 'q-bear' : 'text-slate-200'}`}>{value}</p>
    </div>
  );
}

function EquityCurve({ points }: { points: Array<{ time: number; equity: number; drawdownPercent: number }> }) {
  const width = 640;
  const height = 120;
  const equities = points.map((p) => p.equity);
  const min = Math.min(...equities);
  const max = Math.max(...equities);
  const span = max - min || 1;
  const path = points
    .map((p, i) => {
      const x = (i / Math.max(1, points.length - 1)) * width;
      const y = height - ((p.equity - min) / span) * height;
      return `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
  const last = equities[equities.length - 1];
  const positive = last >= equities[0];

  return (
    <div className="rounded-lg border border-[#252d3a] p-2">
      <div className="mb-1 flex items-center justify-between">
        <p className="text-[10px] uppercase tracking-wider text-slate-500">Equity curve</p>
        <Badge tone={positive ? 'bull' : 'bear'}>{positive ? 'net positive' : 'net negative'}</Badge>
      </div>
      <svg viewBox={`0 0 ${width} ${height}`} className="h-28 w-full" preserveAspectRatio="none">
        <path d={path} fill="none" stroke={positive ? '#22c55e' : '#ef4444'} strokeWidth={1.4} />
      </svg>
      <div className="flex justify-between text-[9px] text-slate-600">
        <span>{new Date(points[0].time * 1000).toLocaleDateString()}</span>
        <span>{new Date(points[points.length - 1].time * 1000).toLocaleDateString()}</span>
      </div>
    </div>
  );
}

interface PaperState {
  account: { balance: number; equity: number; freeMargin: number; marginLevel: number | null; currency: string; leverage: number };
  positions: Array<{ id: string; symbol: string; direction: string; volume: number; entry_price: number; currentPrice: number; pnl: number; stop_loss: number | null; take_profit: number | null }>;
  floatingPnl: number;
  closedPnl: number;
  stats: { totalTrades: number; winRate: number | null; profitFactor: number | null; maxDrawdown: number; exposurePercent: number };
  notes: string[];
}

export function PaperPanel() {
  const { symbol } = useTerminalStore();
  const { session } = useAuth();
  const queryClient = useQueryClient();
  const meta = getSymbol(symbol);
  const [volume, setVolume] = useState(0.1);
  const [sl, setSl] = useState('');
  const [tp, setTp] = useState('');

  const state = useQuery({
    queryKey: ['paper-account'],
    queryFn: () => api.get<PaperState>('/api/paper/account'),
    enabled: Boolean(session?.authenticated && session.plan?.features.includes('paper.trading')),
    refetchInterval: 8000,
  });

  const open = useMutation({
    mutationFn: (direction: 'buy' | 'sell') =>
      api.post('/api/paper/positions', {
        symbol,
        direction,
        volume,
        stopLoss: sl ? Number(sl) : null,
        takeProfit: tp ? Number(tp) : null,
      }),
    onSuccess: () => {
      toast('Paper position opened', 'success');
      void queryClient.invalidateQueries({ queryKey: ['paper-account'] });
    },
    onError: (err: Error) => toast(err.message, 'error'),
  });

  const close = useMutation({
    mutationFn: ({ id, fraction }: { id: string; fraction: number }) => api.post(`/api/paper/positions/${id}`, { fraction }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['paper-account'] }),
    onError: (err: Error) => toast(err.message, 'error'),
  });

  if (!session?.authenticated) return <EmptyState title="Sign in for paper trading" hint="Paper trading uses a virtual balance that is never mixed with a broker account." />;
  if (!session.plan?.features.includes('paper.trading')) {
    return <EmptyState title="Paper trading is a Pro feature" hint="Upgrade to Pro or Premium to use the internal simulator with virtual balance, margin and P&L tracking." action={<a className="q-btn mt-2" href="/pricing">See plans</a>} />;
  }
  if (state.isLoading) return <div className="p-3"><Spinner label="Loading paper account…" /></div>;
  if (state.error) return <div className="p-3"><ErrorState message={(state.error as Error).message} onRetry={() => void state.refetch()} /></div>;

  const data = state.data!;

  return (
    <div className="q-scroll h-full p-2 text-[11px]">
      <div className="grid grid-cols-1 gap-2 lg:grid-cols-[1fr_300px]">
        <div className="space-y-2">
          <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-5">
            <Metric label="Balance" value={data.account.balance.toFixed(2)} />
            <Metric label="Equity" value={data.account.equity.toFixed(2)} />
            <Metric label="Free margin" value={data.account.freeMargin.toFixed(2)} />
            <Metric label="Floating P/L" value={data.floatingPnl.toFixed(2)} tone={data.floatingPnl >= 0 ? 'bull' : 'bear'} />
            <Metric label="Win rate" value={data.stats.winRate === null ? '—' : `${data.stats.winRate}%`} />
          </div>

          <div className="rounded-lg border border-[#252d3a]">
            <table className="q-table">
              <thead><tr><th>Symbol</th><th>Side</th><th>Vol</th><th>Entry</th><th>Now</th><th>SL</th><th>TP</th><th>P/L</th><th /></tr></thead>
              <tbody>
                {!data.positions.length && <tr><td colSpan={9} className="py-3 text-center text-slate-500">No open paper positions.</td></tr>}
                {data.positions.map((p) => (
                  <tr key={p.id}>
                    <td className="text-slate-200">{p.symbol}</td>
                    <td className={p.direction === 'buy' ? 'q-bull' : 'q-bear'}>{p.direction}</td>
                    <td className="q-mono">{p.volume}</td>
                    <td className="q-mono">{p.entry_price.toFixed(meta?.digits ?? 5)}</td>
                    <td className="q-mono">{p.currentPrice.toFixed(meta?.digits ?? 5)}</td>
                    <td className="q-mono text-slate-500">{p.stop_loss?.toFixed(4) ?? '—'}</td>
                    <td className="q-mono text-slate-500">{p.take_profit?.toFixed(4) ?? '—'}</td>
                    <td className={`q-mono ${p.pnl >= 0 ? 'q-bull' : 'q-bear'}`}>{p.pnl.toFixed(2)}</td>
                    <td>
                      <div className="flex gap-1">
                        <button type="button" className="q-btn px-1.5 py-0.5 text-[9px]" onClick={() => close.mutate({ id: p.id, fraction: 1 })}>Close</button>
                        <button type="button" className="q-btn px-1.5 py-0.5 text-[9px]" onClick={() => close.mutate({ id: p.id, fraction: 0.5 })}>50%</button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-[9.5px] text-slate-500">{data.notes.join(' ')}</p>
        </div>

        <div className="space-y-1.5 rounded-lg border border-[#252d3a] p-2">
          <p className="text-[10px] uppercase tracking-wider text-slate-500">New order · {symbol}</p>
          <Field label="Volume (lots)">
            <input type="number" step={0.01} min={0.01} className="q-input px-1.5 py-1 text-[10.5px]" value={volume} onChange={(e) => setVolume(Number(e.target.value))} />
          </Field>
          <div className="grid grid-cols-2 gap-1">
            <Field label="Stop loss"><input className="q-input px-1.5 py-1 text-[10.5px]" value={sl} onChange={(e) => setSl(e.target.value)} placeholder="optional" /></Field>
            <Field label="Take profit"><input className="q-input px-1.5 py-1 text-[10.5px]" value={tp} onChange={(e) => setTp(e.target.value)} placeholder="optional" /></Field>
          </div>
          <div className="grid grid-cols-2 gap-1">
            <button type="button" className="q-btn justify-center border-emerald-500/40 text-emerald-300" disabled={open.isPending} onClick={() => open.mutate('buy')}>Buy</button>
            <button type="button" className="q-btn justify-center border-rose-500/40 text-rose-300" disabled={open.isPending} onClick={() => open.mutate('sell')}>Sell</button>
          </div>
          <p className="text-[9px] leading-relaxed text-slate-600">
            Fills at the live bid/ask plus spread. Margin, volume step and SL/TP direction are validated server-side.
            Leverage 1:{data.account.leverage}.
          </p>
        </div>
      </div>
    </div>
  );
}

export function LogsPanel() {
  const health = useQuery({
    queryKey: ['health'],
    queryFn: () => api.get<{
      status: string;
      latencyMs: number;
      database: { ok: boolean; target: string; error: string | null };
      providers: Array<{ id: string; label: string; configured: boolean; inChain: boolean; status: string }>;
      aiProviders: Array<{ id: string; label: string; configured: boolean }>;
      mt5Gateway: { reachable: boolean; connected: boolean; message: string };
    }>('/api/health'),
    refetchInterval: 15000,
  });

  return (
    <div className="q-scroll h-full space-y-2 p-2 text-[11px]">
      {health.isLoading && <Spinner label="Probing services…" />}
      {health.error && <ErrorState message={(health.error as Error).message} onRetry={() => void health.refetch()} />}
      {health.data && (
        <>
          <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
            <Metric label="Platform" value={health.data.status} tone={health.data.status === 'ok' ? 'bull' : 'bear'} />
            <Metric label="Database" value={health.data.database.ok ? 'ok' : 'down'} tone={health.data.database.ok ? 'bull' : 'bear'} />
            <Metric label="Probe latency" value={`${health.data.latencyMs} ms`} />
            <Metric label="MT5 gateway" value={health.data.mt5Gateway.reachable ? 'reachable' : 'offline'} />
          </div>
          <div className="rounded-lg border border-[#252d3a] p-2">
            <p className="mb-1 text-[10px] uppercase tracking-wider text-slate-500">Market data chain</p>
            {health.data.providers.map((p) => (
              <div key={p.id} className="flex items-center justify-between py-0.5">
                <span className="text-slate-300">{p.label}</span>
                <Badge tone={p.inChain && p.configured ? 'bull' : p.inChain ? 'warn' : 'neutral'}>
                  {p.inChain ? (p.configured ? p.status : 'missing key') : 'idle'}
                </Badge>
              </div>
            ))}
          </div>
          <div className="rounded-lg border border-[#252d3a] p-2">
            <p className="mb-1 text-[10px] uppercase tracking-wider text-slate-500">AI providers</p>
            {health.data.aiProviders.map((p) => (
              <div key={p.id} className="flex items-center justify-between py-0.5">
                <span className="text-slate-300">{p.label}</span>
                <Badge tone={p.configured ? 'bull' : 'neutral'}>{p.configured ? 'configured' : 'no key'}</Badge>
              </div>
            ))}
          </div>
          <div className="rounded-lg border border-[#252d3a] p-2 text-[10px] leading-relaxed text-slate-500">
            <p>Database target: {health.data.database.target}</p>
            <p>MT5: {health.data.mt5Gateway.message}</p>
            <p className="mt-1">
              This panel reports live service health. Per-request trading logs are written to the database
              (audit_logs) and are visible to administrators in the admin console.
            </p>
          </div>
        </>
      )}
    </div>
  );
}
