'use client';

import { useMutation, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Play, Sparkles } from 'lucide-react';
import { api } from '@/lib/client/api';
import { useTerminalStore } from '@/stores/terminal';
import { Badge, EmptyState, ErrorState, Field, Spinner, toast } from '@/components/ui/primitives';
import { useAuth } from '@/components/providers';
import { getSymbol } from '@/lib/market/catalog';

interface SignalComponent {
  id: string;
  label: string;
  score: number;
  weight: number;
  explanation: string;
  group: string;
}

interface SignalPayload {
  signal: {
    symbol: string;
    timeframe: string;
    action: 'STRONG_BUY' | 'BUY' | 'HOLD' | 'SELL' | 'STRONG_SELL';
    score: number;
    confidence: number;
    components: SignalComponent[];
    supporting: string[];
    contradicting: string[];
    setup: {
      direction: 'long' | 'short' | 'none';
      entryLow: number | null;
      entryHigh: number | null;
      stopLoss: number | null;
      targets: Array<{ label: string; price: number; rMultiple: number }>;
      riskReward: number | null;
      invalidation: string | null;
    };
    marketConditions: Record<string, string>;
    reasoning: string[];
    dataStatus: string;
    dataSource: string;
    repaintRisk: string;
    expiresAt: number;
    disclaimer: string;
    minimumConfluence: number;
  };
  context: {
    trend: { label: string };
    momentum: { rsi: number | null; macdHistogram: number | null };
    volatility: { atr: number | null; atrPercent: number | null };
    structure: { bias: number; bos: string | null; choch: string | null };
    levels: { nearestSupport: number | null; nearestResistance: number | null };
    higher: Record<string, { trend: { label: string }; rsi: number | null }>;
  };
  data: { status: string; source: string; candles: number; warnings: string[] };
}

const ACTION_TONE: Record<string, 'bull' | 'bear' | 'neutral' | 'warn'> = {
  STRONG_BUY: 'bull',
  BUY: 'bull',
  HOLD: 'neutral',
  SELL: 'bear',
  STRONG_SELL: 'bear',
};

export function SignalsPanel({ onOpenPaper }: { onOpenPaper?: () => void }) {
  const { symbol, timeframe } = useTerminalStore();
  const { session } = useAuth();
  const meta = getSymbol(symbol);
  const digits = meta?.digits ?? 5;
  const [minConfluence, setMinConfluence] = useState(25);

  const query = useQuery({
    queryKey: ['signal', symbol, timeframe, minConfluence],
    queryFn: () =>
      api.get<SignalPayload>(
        `/api/signals?symbol=${encodeURIComponent(symbol)}&timeframe=${timeframe}&mtf=H1,H4,D1&minConfluence=${minConfluence}`,
      ),
    refetchInterval: 20000,
  });

  if (query.isLoading) return <div className="p-3"><Spinner label="Computing confluence…" /></div>;
  if (query.error) return <div className="p-3"><ErrorState message={(query.error as Error).message} onRetry={() => void query.refetch()} /></div>;
  if (!query.data) return <EmptyState title="No signal yet" hint="Select a symbol and timeframe to compute a signal." />;

  const { signal, context } = query.data;
  const tone = ACTION_TONE[signal.action] ?? 'neutral';

  return (
    <div className="q-scroll h-full space-y-2.5 p-2 text-[11.5px]">
      <div className="rounded-lg border border-[#252d3a] bg-[#0d1420] p-2">
        <div className="flex items-center justify-between">
          <div>
            <p className="text-[10px] uppercase tracking-wider text-slate-500">{signal.symbol} · {signal.timeframe}</p>
            <p className={`text-lg font-semibold ${signal.action.includes('BUY') ? 'q-bull' : signal.action.includes('SELL') ? 'q-bear' : 'text-slate-300'}`}>
              {signal.action.replace('_', ' ')}
            </p>
          </div>
          <div className="text-right">
            <Badge tone={tone}>{signal.score.toFixed(0)} score</Badge>
            <p className="mt-1 text-[10px] text-slate-500">confluence {signal.confidence}/100</p>
          </div>
        </div>
        <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-800">
          <div
            className={`h-full rounded-full ${signal.score >= 0 ? 'bg-emerald-400' : 'bg-rose-400'}`}
            style={{ width: `${Math.min(100, Math.abs(signal.score))}%` }}
          />
        </div>
        <p className="mt-1 text-[9.5px] leading-relaxed text-slate-500">
          {signal.disclaimer}
        </p>
      </div>

      <div className="rounded-lg border border-[#252d3a] p-2">
        <p className="mb-1 text-[10px] uppercase tracking-wider text-slate-500">Trade setup</p>
        {signal.setup.direction === 'none' ? (
          <p className="text-[11px] text-slate-400">No qualifying setup — confluence is below your minimum of {signal.minimumConfluence}.</p>
        ) : (
          <div className="grid grid-cols-2 gap-1 text-[10.5px]">
            <Row label="Direction" value={signal.setup.direction.toUpperCase()} />
            <Row label="Entry zone" value={signal.setup.entryLow !== null && signal.setup.entryHigh !== null ? `${signal.setup.entryLow.toFixed(digits)} – ${signal.setup.entryHigh.toFixed(digits)}` : '—'} />
            <Row label="Stop loss" value={signal.setup.stopLoss?.toFixed(digits) ?? '—'} />
            {signal.setup.targets.map((t) => (
              <Row key={t.label} label={t.label} value={`${t.price.toFixed(digits)} (${t.rMultiple}R)`} />
            ))}
            <Row label="Final R:R" value={signal.setup.riskReward ? `${signal.setup.riskReward}:1` : '—'} />
            <Row label="Invalidation" value={signal.setup.invalidation ?? '—'} />
          </div>
        )}
        <div className="mt-2 flex gap-1">
          <input
            type="number"
            className="q-input px-2 py-1 text-[10.5px]"
            value={minConfluence}
            min={5}
            max={80}
            onChange={(e) => setMinConfluence(Number(e.target.value))}
            title="Minimum confluence to emit BUY/SELL"
          />
          <button type="button" className="q-btn" onClick={() => void query.refetch()}><Play size={11} /> Recompute</button>
          {signal.setup.direction !== 'none' && session?.authenticated && (
            <button type="button" className="q-btn q-btn-primary" onClick={onOpenPaper}>Open paper trade</button>
          )}
        </div>
      </div>

      <div className="rounded-lg border border-[#252d3a] p-2">
        <p className="mb-1 text-[10px] uppercase tracking-wider text-slate-500">Confluence factors</p>
        <div className="space-y-1">
          {signal.components.map((c) => (
            <div key={c.id}>
              <div className="flex items-center justify-between gap-2">
                <span className="truncate text-[10.5px] text-slate-300">{c.label}</span>
                <span className={`q-mono text-[10px] ${c.score > 0 ? 'q-bull' : c.score < 0 ? 'q-bear' : 'text-slate-500'}`}>
                  {c.score > 0 ? '+' : ''}{(c.score * c.weight).toFixed(1)}
                </span>
              </div>
              <div className="mt-0.5 h-0.5 rounded bg-slate-800">
                <div
                  className={`h-0.5 rounded ${c.score >= 0 ? 'bg-emerald-400/70' : 'bg-rose-400/70'}`}
                  style={{ width: `${Math.min(100, Math.abs(c.score) * 100)}%` }}
                />
              </div>
              <p className="mt-0.5 line-clamp-2 text-[9.5px] leading-snug text-slate-500">{c.explanation}</p>
            </div>
          ))}
        </div>
      </div>

      {(signal.supporting.length > 0 || signal.contradicting.length > 0) && (
        <div className="rounded-lg border border-[#252d3a] p-2">
          <p className="mb-1 text-[10px] uppercase tracking-wider text-slate-500">Evidence</p>
          {signal.supporting.map((s, i) => <p key={`s${i}`} className="text-[10.5px] text-emerald-300/90">+ {s}</p>)}
          {signal.contradicting.map((s, i) => <p key={`c${i}`} className="text-[10.5px] text-rose-300/90">− {s}</p>)}
        </div>
      )}

      <div className="rounded-lg border border-[#252d3a] p-2 text-[10.5px]">
        <p className="mb-1 text-[10px] uppercase tracking-wider text-slate-500">Market conditions</p>
        <div className="grid grid-cols-2 gap-1">
          {Object.entries(signal.marketConditions).map(([k, v]) => <Row key={k} label={k} value={v} />)}
        </div>
        <p className="mt-1.5 text-[9.5px] text-slate-500">
          Data: {signal.dataStatus} via {signal.dataSource} · closed-candle only · repaint risk: {signal.repaintRisk} ·
          expires {new Date(signal.expiresAt * 1000).toLocaleTimeString()}
        </p>
        <p className="mt-1 text-[9.5px] text-slate-500">
          Higher timeframes: {Object.entries(context.higher).map(([tf, h]) => `${tf} ${h.trend.label}`).join(' · ') || 'n/a'}
        </p>
      </div>
    </div>
  );
}

interface ScannerRow {
  symbol: string;
  timeframe: string;
  direction: 'bullish' | 'bearish' | 'neutral';
  signals: Array<{ id: string; label: string; direction: string; detail: string }>;
  action: string;
  confidence: number;
  score: number;
  price: number;
  atrPercent: number | null;
  trend: string;
  rsi: number | null;
  changePercent: number | null;
  dataStatus: string;
}

export function ScannerPanel() {
  const { symbol, timeframe } = useTerminalStore();
  const { session } = useAuth();
  const [rules, setRules] = useState<string[]>(['ema-cross', 'rsi-overbought', 'rsi-oversold', 'macd-cross', 'structure-shift', 'volume-spike']);
  const [symbolsText, setSymbolsText] = useState('XAUUSD, EURUSD, GBPUSD, USDJPY, BTCUSD, ETHUSD, NAS100, SPX500');
  const [timeframes, setTimeframes] = useState<string[]>([timeframe]);
  const [minConfidence, setMinConfidence] = useState(0);

  const catalog = useQuery({
    queryKey: ['scanner-rules'],
    queryFn: () => api.get<{ rules: Array<{ id: string; label: string; description: string }> }>('/api/scanner'),
  });

  const scan = useMutation({
    mutationFn: () =>
      api.post<{ rows: ScannerRow[]; scanned: number; matched: number; durationMs: number; errors: Array<{ symbol: string; timeframe: string; error: string }>; disclaimer: string }>(
        '/api/scanner',
        {
          symbols: symbolsText.split(',').map((s) => s.trim().toUpperCase()).filter(Boolean).slice(0, 40),
          timeframes,
          rules,
          minConfidence,
          maxResults: 60,
        },
      ),
    onError: (err: Error) => toast(err.message, 'error'),
  });

  if (!session?.authenticated) return <EmptyState title="Scanner requires an account" hint="The Basic plan includes the scanner; the Pro plan raises symbol limits." />;

  return (
    <div className="q-scroll h-full space-y-2 p-2 text-[11px]">
      <div className="rounded-lg border border-[#252d3a] p-2">
        <Field label="Symbols (comma separated)">
          <input className="q-input px-2 py-1 text-[10.5px]" value={symbolsText} onChange={(e) => setSymbolsText(e.target.value)} />
        </Field>
        <div className="mt-1.5 flex flex-wrap gap-1">
          {(['M5', 'M15', 'M30', 'H1', 'H4', 'D1'] as const).map((tf) => (
            <button
              key={tf}
              type="button"
              className={`q-btn px-1.5 py-0.5 text-[9.5px] ${timeframes.includes(tf) ? 'border-cyan-500/60 text-cyan-200' : ''}`}
              onClick={() => setTimeframes((prev) => (prev.includes(tf) ? prev.filter((t) => t !== tf) : [...prev, tf].slice(-3)))}
            >
              {tf}
            </button>
          ))}
        </div>
        <div className="mt-1.5">
          <p className="mb-1 text-[10px] uppercase tracking-wider text-slate-500">Rules</p>
          <div className="flex flex-wrap gap-1">
            {catalog.data?.rules.map((rule) => (
              <button
                key={rule.id}
                type="button"
                title={rule.description}
                className={`q-btn px-1.5 py-0.5 text-[9.5px] ${rules.includes(rule.id) ? 'border-cyan-500/60 text-cyan-200' : ''}`}
                onClick={() => setRules((prev) => (prev.includes(rule.id) ? prev.filter((r) => r !== rule.id) : [...prev, rule.id]))}
              >
                {rule.label}
              </button>
            ))}
          </div>
        </div>
        <div className="mt-1.5 flex items-center gap-1">
          <input
            type="number"
            className="q-input px-2 py-1 text-[10.5px]"
            value={minConfidence}
            min={0}
            max={95}
            onChange={(e) => setMinConfidence(Number(e.target.value))}
            title="Minimum confidence"
          />
          <button type="button" className="q-btn q-btn-primary flex-1 justify-center" onClick={() => scan.mutate()} disabled={scan.isPending || !rules.length || !timeframes.length}>
            {scan.isPending ? 'Scanning…' : 'Run scan'}
          </button>
        </div>
      </div>

      {scan.data && (
        <p className="text-[9.5px] text-slate-500">
          {scan.data.matched} matches from {scan.data.scanned} combinations in {scan.data.durationMs}ms
          {scan.data.errors.length > 0 && ` · ${scan.data.errors.length} failed`}
        </p>
      )}

      {scan.data?.rows.length ? (
        <div className="overflow-x-auto rounded border border-[#252d3a]">
          <table className="q-table">
            <thead>
              <tr>
                <th>Symbol</th>
                <th>TF</th>
                <th>Signal</th>
                <th>Conf</th>
                <th>Price</th>
                <th>ATR%</th>
                <th>Trend</th>
              </tr>
            </thead>
            <tbody>
              {scan.data.rows.map((row, i) => (
                <tr key={`${row.symbol}-${row.timeframe}-${i}`}>
                  <td className="text-slate-200">{row.symbol}</td>
                  <td className="text-slate-500">{row.timeframe}</td>
                  <td>
                    <span className={row.direction === 'bullish' ? 'q-bull' : row.direction === 'bearish' ? 'q-bear' : 'text-slate-400'}>
                      {row.signals[0]?.label ?? row.action}
                    </span>
                    <span className="ml-1 text-[9px] text-slate-600">+{Math.max(0, row.signals.length - 1)}</span>
                  </td>
                  <td className="q-mono">{row.confidence}</td>
                  <td className="q-mono text-slate-300">{row.price.toFixed(row.price > 100 ? 2 : 5)}</td>
                  <td className="q-mono text-slate-400">{row.atrPercent?.toFixed(2) ?? '—'}</td>
                  <td className="text-slate-400">{row.trend}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : scan.isSuccess ? (
        <EmptyState title="No matches" hint="Loosen the rules, add symbols or lower the confidence filter." />
      ) : null}
      {scan.data?.disclaimer && <p className="text-[9.5px] leading-relaxed text-slate-600">{scan.data.disclaimer}</p>}
    </div>
  );
}

interface AiResult {
  analysis: {
    marketSummary: { condition: string; trend: string; momentum: string; volatility: string; structure: string; keyLevels: string[] };
    scenarios: { bullish: { condition: string; triggers: string[]; target?: string }; bearish: { condition: string; triggers: string[]; target?: string }; neutral: { condition: string; triggers: string[]; target?: string } };
    setup: { direction: string; entryZone: string; stopLoss: string; takeProfits: string[]; riskReward: string; invalidation: string };
    rationale: { supporting: string[]; conflicting: string[]; explanation: string };
    provider: string;
    providerLabel: string;
    model: string | null;
    dataLabel: string;
    engineNote: string;
    disclaimer: string;
    warnings: string[];
    fallbackUsed: boolean;
    latencyMs: number;
  };
  data: { status: string; source: string; warnings: string[] };
}

export function AiPanel() {
  const { symbol, timeframe } = useTerminalStore();
  const { session } = useAuth();
  const [provider, setProvider] = useState('rules');

  const providers = useQuery({
    queryKey: ['ai-providers'],
    queryFn: () => api.get<{ providers: Array<{ id: string; label: string; configured: boolean; model: string | null }>; default: string }>('/api/ai/providers'),
  });

  const run = useMutation({
    mutationFn: () => api.post<AiResult>('/api/ai/analyze', { symbol, timeframe, provider }),
    onError: (err: Error) => toast(err.message, 'error'),
  });

  if (!session?.authenticated) {
    return <EmptyState title="AI analysis requires an account" hint="The deterministic engine is available on every plan; LLM providers unlock on Pro and above." action={<a className="q-btn mt-2" href="/login">Sign in</a>} />;
  }

  const analysis = run.data?.analysis;

  return (
    <div className="q-scroll h-full space-y-2 p-2 text-[11.5px]">
      <div className="rounded-lg border border-[#252d3a] p-2">
        <div className="flex items-center gap-1">
          <select className="q-input px-2 py-1 text-[10.5px]" value={provider} onChange={(e) => setProvider(e.target.value)}>
            {providers.data?.providers.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}{p.configured ? '' : ' (not configured)'}
              </option>
            ))}
          </select>
          <button type="button" className="q-btn q-btn-primary" onClick={() => run.mutate()} disabled={run.isPending}>
            <Sparkles size={11} /> {run.isPending ? 'Analysing…' : 'Analyse'}
          </button>
        </div>
        <p className="mt-1 text-[9.5px] leading-relaxed text-slate-500">
          Keys stay on the server. The model only sees the structured snapshot built from provider data — never invented prices.
        </p>
      </div>

      {run.isPending && <Spinner label="Building structured snapshot and analysing…" />}

      {analysis && (
        <>
          <div className="rounded-lg border border-[#252d3a] bg-[#0d1420] p-2">
            <div className="mb-1 flex items-center justify-between">
              <p className="text-[10px] uppercase tracking-wider text-slate-500">{analysis.providerLabel}</p>
              <Badge tone={analysis.dataLabel === 'Live Data' ? 'bull' : analysis.dataLabel === 'Simulated Analysis' ? 'warn' : 'info'}>{analysis.dataLabel}</Badge>
            </div>
            <p className="text-[11px] leading-relaxed text-slate-200">{analysis.marketSummary.condition}</p>
            <div className="mt-1.5 space-y-0.5 text-[10.5px] text-slate-400">
              <p><span className="text-slate-500">Trend:</span> {analysis.marketSummary.trend}</p>
              <p><span className="text-slate-500">Momentum:</span> {analysis.marketSummary.momentum}</p>
              <p><span className="text-slate-500">Volatility:</span> {analysis.marketSummary.volatility}</p>
              <p><span className="text-slate-500">Structure:</span> {analysis.marketSummary.structure}</p>
            </div>
            {analysis.marketSummary.keyLevels.length > 0 && (
              <p className="mt-1 text-[10px] text-cyan-300/80">{analysis.marketSummary.keyLevels.join(' · ')}</p>
            )}
          </div>

          <div className="grid grid-cols-1 gap-1.5">
            {(['bullish', 'bearish', 'neutral'] as const).map((key) => {
              const scenario = analysis.scenarios[key];
              return (
                <div key={key} className={`rounded-lg border p-2 ${key === 'bullish' ? 'border-emerald-500/25' : key === 'bearish' ? 'border-rose-500/25' : 'border-[#252d3a]'}`}>
                  <p className={`text-[10px] uppercase tracking-wider ${key === 'bullish' ? 'text-emerald-300' : key === 'bearish' ? 'text-rose-300' : 'text-slate-400'}`}>{key} scenario</p>
                  <p className="mt-0.5 text-[10.5px] leading-relaxed text-slate-300">{scenario.condition}</p>
                  {scenario.triggers.length > 0 && (
                    <ul className="mt-1 space-y-0.5">
                      {scenario.triggers.map((t, i) => <li key={i} className="text-[10px] text-slate-500">• {t}</li>)}
                    </ul>
                  )}
                  {scenario.target && <p className="mt-1 text-[10px] text-slate-400">{scenario.target}</p>}
                </div>
              );
            })}
          </div>

          <div className="rounded-lg border border-[#252d3a] p-2">
            <p className="mb-1 text-[10px] uppercase tracking-wider text-slate-500">Proposed setup</p>
            <div className="grid grid-cols-2 gap-1 text-[10.5px]">
              <Row label="Direction" value={analysis.setup.direction} />
              <Row label="Entry zone" value={analysis.setup.entryZone} />
              <Row label="Stop" value={analysis.setup.stopLoss} />
              <Row label="R:R" value={analysis.setup.riskReward} />
              {analysis.setup.takeProfits.map((tp) => <Row key={tp} label="Target" value={tp} />)}
            </div>
            <p className="mt-1 text-[10px] leading-relaxed text-amber-200/80">{analysis.setup.invalidation}</p>
          </div>

          <div className="rounded-lg border border-[#252d3a] p-2">
            <p className="mb-1 text-[10px] uppercase tracking-wider text-slate-500">Explainability</p>
            {analysis.rationale.supporting.map((s, i) => <p key={`s${i}`} className="text-[10.5px] text-emerald-300/90">+ {s}</p>)}
            {analysis.rationale.conflicting.map((s, i) => <p key={`c${i}`} className="text-[10.5px] text-rose-300/90">− {s}</p>)}
            <p className="mt-1 text-[10.5px] leading-relaxed text-slate-400">{analysis.rationale.explanation}</p>
          </div>

          <div className="rounded border border-[#252d3a] p-2 text-[9.5px] leading-relaxed text-slate-500">
            <p>{analysis.engineNote}</p>
            {analysis.model && <p>Model: {analysis.model} · latency {analysis.latencyMs}ms</p>}
            {analysis.fallbackUsed && <p className="text-amber-300">Fallback engine used — the external model was unavailable or returned invalid output.</p>}
            {analysis.warnings.map((warning, i) => <p key={i} className="text-amber-300/80">{warning}</p>)}
            <p className="mt-1 text-slate-600">{analysis.disclaimer}</p>
          </div>
        </>
      )}
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-2">
      <span className="text-slate-500">{label}</span>
      <span className="q-mono truncate text-right text-slate-300">{value}</span>
    </div>
  );
}
