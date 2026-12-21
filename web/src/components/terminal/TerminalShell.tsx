'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, Newspaper, Search, Settings2, SlidersHorizontal } from 'lucide-react';
import { TopBar } from '@/components/terminal/TopBar';
import { DrawingToolbar } from '@/components/terminal/DrawingToolbar';
import { TradingChart } from '@/components/terminal/TradingChart';
import { SymbolSearch } from '@/components/terminal/SymbolSearch';
import { IndicatorDialog } from '@/components/terminal/IndicatorDialog';
import { AlertsPanel, InfoPanel, WatchlistPanel } from '@/components/panels/marketPanels';
import { AiPanel, ScannerPanel, SignalsPanel } from '@/components/panels/analysisPanels';
import { BacktestPanel, LogsPanel, PaperPanel } from '@/components/panels/tradingPanels';
import { useTerminalStore, type RightPanel, type BottomPanel, type DrawingShape } from '@/stores/terminal';
import { useAuth } from '@/components/providers';
import { api } from '@/lib/client/api';
import { getSymbol } from '@/lib/market/catalog';
import type { DataStatus } from '@/types/market';
import { EmptyState } from '@/components/ui/primitives';

const RIGHT_TABS: Array<{ id: RightPanel; label: string }> = [
  { id: 'watchlist', label: 'Watchlist' },
  { id: 'scanner', label: 'Scanner' },
  { id: 'signals', label: 'Signals' },
  { id: 'ai', label: 'AI' },
  { id: 'news', label: 'News' },
  { id: 'alerts', label: 'Alerts' },
  { id: 'info', label: 'Order / Info' },
];

const BOTTOM_TABS: Array<{ id: BottomPanel; label: string }> = [
  { id: 'backtest', label: 'Strategy tester' },
  { id: 'paper', label: 'Paper trading' },
  { id: 'journal', label: 'Journal' },
  { id: 'logs', label: 'Console' },
];

export function TerminalShell() {
  const {
    symbol,
    timeframe,
    chartType,
    indicators,
    drawings,
    setDrawings,
    drawingColor,
    drawingsLocked,
    drawingsHidden,
    magnet,
    activeTool,
    rightPanel,
    setRightPanel,
    bottomPanel,
    setBottomPanel,
    showSidebar,
    toggleSidebar,
    showBottom,
    toggleBottom,
  } = useTerminalStore();

  const { session } = useAuth();
  const [dataStatus, setDataStatus] = useState<DataStatus>('UNAVAILABLE');
  const [source, setSource] = useState<string>('');
  const [symbolOpen, setSymbolOpen] = useState(false);
  const [indicatorOpen, setIndicatorOpen] = useState(false);
  const [sidebarWidth, setSidebarWidth] = useState(300);
  const [bottomHeight, setBottomHeight] = useState(260);
  const dragRef = useRef<{ kind: 'sidebar' | 'bottom'; start: number; value: number } | null>(null);
  const loadedRef = useRef<string>('');

  const meta = getSymbol(symbol);

  const handleStatus = useCallback((info: { status: DataStatus; source: string }) => {
    setDataStatus(info.status);
    setSource(info.source);
  }, []);

  const serverDrawings = useTerminalStore((state) => state.drawings);
  const drawingsKey = `${symbol}:${timeframe}`;

  useEffect(() => {
    if (!session?.authenticated) return;
    if (loadedRef.current === drawingsKey) return;
    loadedRef.current = drawingsKey;
    api
      .get<{ drawings: DrawingShape[] }>(`/api/drawings?symbol=${encodeURIComponent(symbol)}&timeframe=${timeframe}`)
      .then((res) => setDrawings(res.drawings))
      .catch(() => {
        /* drawings are a convenience layer: a failure leaves the local set intact */
      });
  }, [session?.authenticated, symbol, timeframe, drawingsKey, setDrawings]);

  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const handleDrawingsChange = useCallback(
    (next: DrawingShape[]) => {
      setDrawings(next);
      if (!session?.authenticated) return;
      if (saveTimer.current) clearTimeout(saveTimer.current);
      saveTimer.current = setTimeout(() => {
        void api
          .post('/api/drawings', { symbol, timeframe, drawings: next })
          .catch(() => undefined);
      }, 700);
    },
    [setDrawings, session?.authenticated, symbol, timeframe],
  );

  useEffect(() => {
    const onMove = (event: PointerEvent) => {
      if (!dragRef.current) return;
      if (dragRef.current.kind === 'sidebar') {
        const delta = dragRef.current.start - event.clientX;
        setSidebarWidth(Math.min(440, Math.max(240, dragRef.current.value + delta)));
      } else {
        const delta = dragRef.current.start - event.clientY;
        setBottomHeight(Math.min(520, Math.max(140, dragRef.current.value + delta)));
      }
    };
    const onUp = () => {
      dragRef.current = null;
      document.body.style.cursor = '';
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, []);

  const startDrag = (kind: 'sidebar' | 'bottom') => (event: React.PointerEvent) => {
    dragRef.current = { kind, start: kind === 'sidebar' ? event.clientX : event.clientY, value: kind === 'sidebar' ? sidebarWidth : bottomHeight };
    document.body.style.cursor = kind === 'sidebar' ? 'col-resize' : 'row-resize';
  };

  const statusWarnings = useMemo(
    () => dataStatus === 'LIVE' ? null : 'Non-live data — analysis is computed on provider history / synthetic series.',
    [dataStatus],
  );

  return (
    <div className="flex h-[100dvh] flex-col overflow-hidden bg-[#0b0e14] text-slate-200">
      <TopBar
        dataStatus={dataStatus}
        onOpenSymbolSearch={() => setSymbolOpen(true)}
        onOpenIndicators={() => setIndicatorOpen(true)}
        onOpenSettings={() => { setRightPanel('info'); }}
        onOpenAlerts={() => setRightPanel('alerts')}
        onOpenAi={() => setRightPanel('ai')}
      />

      {statusWarnings && (
        <div className="flex items-center justify-between gap-2 border-b border-amber-500/20 bg-amber-500/[0.06] px-3 py-1 text-[10px] text-amber-200/90">
          <span>{statusWarnings} {source && `Source: ${source}.`}</span>
          <a href="/status" className="hidden shrink-0 underline sm:inline">Data policy</a>
        </div>
      )}

      <div className="flex min-h-0 flex-1">
        <DrawingToolbar onClear={() => handleDrawingsChange([])} />

        <div className="flex min-w-0 flex-1 flex-col">
          <div className="relative min-h-0 flex-1">
            <TradingChart
              symbol={symbol}
              timeframe={timeframe}
              chartType={chartType}
              indicators={indicators}
              activeTool={activeTool}
              drawingColor={drawingColor}
              drawings={drawings}
              magnet={magnet}
              drawingsLocked={drawingsLocked}
              drawingsHidden={drawingsHidden}
              onAddDrawing={(drawing) => handleDrawingsChange([...serverDrawings, drawing])}
              onRemoveDrawing={(id) => handleDrawingsChange(serverDrawings.filter((d) => d.id !== id))}
              onStatus={handleStatus}
            />
            <div className="pointer-events-none absolute left-2 top-2 hidden items-center gap-1 md:flex">
              <span className="rounded border border-[#252d3a] bg-[#111722]/90 px-1.5 py-0.5 text-[9.5px] uppercase tracking-wider text-slate-400">
                {meta?.assetClass}
              </span>
            </div>
          </div>

          {showBottom && (
            <>
              <div
                role="separator"
                aria-orientation="horizontal"
                onPointerDown={startDrag('bottom')}
                className="h-1 shrink-0 cursor-row-resize bg-[#252d3a]/50 hover:bg-cyan-500/40"
              />
              <section className="flex shrink-0 flex-col border-t border-[#252d3a] bg-[#0d1119]" style={{ height: bottomHeight }}>
                <div className="flex items-center justify-between border-b border-[#252d3a] px-1">
                  <div className="flex overflow-x-auto">
                    {BOTTOM_TABS.map((tab) => (
                      <button
                        key={tab.id}
                        type="button"
                        className={`q-tab whitespace-nowrap ${bottomPanel === tab.id ? 'text-cyan-200' : ''}`}
                        data-active={bottomPanel === tab.id}
                        onClick={() => setBottomPanel(tab.id)}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>
                  <div className="flex items-center gap-1">
                    <a href="/docs" className="text-[10px] text-slate-500 hover:text-cyan-300">Docs</a>
                    <button type="button" className="q-btn px-1 py-0.5" onClick={toggleBottom} title="Collapse panel"><ChevronDown size={11} /></button>
                  </div>
                </div>
                <div className="min-h-0 flex-1">
                  {bottomPanel === 'backtest' && <BacktestPanel />}
                  {bottomPanel === 'paper' && <PaperPanel />}
                  {bottomPanel === 'journal' && <JournalPanel />}
                  {bottomPanel === 'logs' && <LogsPanel />}
                </div>
              </section>
            </>
          )}

          {!showBottom && (
            <button type="button" onClick={toggleBottom} className="flex items-center justify-center gap-1 border-t border-[#252d3a] bg-[#0d1119] py-0.5 text-[9.5px] text-slate-500 hover:text-cyan-300">
              <ChevronDown size={10} className="rotate-180" /> Open bottom panel
            </button>
          )}
        </div>

        {showSidebar && (
          <>
            <div
              role="separator"
              aria-orientation="vertical"
              onPointerDown={startDrag('sidebar')}
              className="w-1 shrink-0 cursor-col-resize bg-[#252d3a]/50 hover:bg-cyan-500/40"
            />
            <aside className="flex shrink-0 flex-col border-l border-[#252d3a] bg-[#111722]" style={{ width: sidebarWidth }}>
              <div className="flex items-center gap-1 overflow-x-auto border-b border-[#252d3a] px-1">
                {RIGHT_TABS.map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    className={`q-tab whitespace-nowrap ${rightPanel === tab.id ? 'text-cyan-200' : ''}`}
                    data-active={rightPanel === tab.id}
                    onClick={() => setRightPanel(tab.id)}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
              <div className="min-h-0 flex-1">
                {rightPanel === 'watchlist' && <WatchlistPanel />}
                {rightPanel === 'scanner' && <ScannerPanel />}
                {rightPanel === 'signals' && <SignalsPanel onOpenPaper={() => { setBottomPanel('paper'); if (!showBottom) toggleBottom(); }} />}
                {rightPanel === 'ai' && <AiPanel />}
                {rightPanel === 'alerts' && <AlertsPanel />}
                {rightPanel === 'info' && <InfoPanel />}
                {rightPanel === 'news' && (
                  <EmptyState
                    icon={<Newspaper size={20} />}
                    title="News feed not implemented"
                    hint="The platform will not display fabricated headlines. A licensed news provider adapter is on the roadmap; until then this tab stays empty on purpose."
                  />
                )}
              </div>
            </aside>
          </>
        )}
      </div>

      <div className="flex items-center justify-between gap-2 border-t border-[#252d3a] bg-[#0d1119] px-2 py-0.5 text-[9.5px] text-slate-500">
        <div className="flex items-center gap-2">
          <button type="button" className="hover:text-cyan-300" onClick={() => setSymbolOpen(true)}><Search size={10} className="inline" /> Symbol</button>
          <button type="button" className="hover:text-cyan-300" onClick={() => setIndicatorOpen(true)}><SlidersHorizontal size={10} className="inline" /> Indicators</button>
          <button type="button" className="hover:text-cyan-300" onClick={toggleSidebar}>{showSidebar ? 'Hide' : 'Show'} sidebar</button>
          <button type="button" className="hover:text-cyan-300" onClick={toggleBottom}>{showBottom ? 'Hide' : 'Show'} bottom</button>
        </div>
        <div className="flex items-center gap-2">
          <span>{symbol} · {timeframe} · {dataStatus}</span>
          <a href="/status" className="hover:text-cyan-300"><Settings2 size={10} className="inline" /> Status</a>
        </div>
      </div>

      <SymbolSearch open={symbolOpen} onClose={() => setSymbolOpen(false)} onSelect={(next) => useTerminalStore.getState().setSymbol(next)} />
      <IndicatorDialog open={indicatorOpen} onClose={() => setIndicatorOpen(false)} />
    </div>
  );
}

interface JournalEntry {
  id: string;
  symbol: string;
  direction: string;
  entry_price: number | null;
  exit_price: number | null;
  pnl: number | null;
  r_multiple: number | null;
  setup: string | null;
  notes: string | null;
  tags: string | null;
  created_at: number;
}

function JournalPanel() {
  const { session } = useAuth();
  const { symbol } = useTerminalStore();
  const [notes, setNotes] = useState('');
  const [setup, setSetup] = useState('');
  const [direction, setDirection] = useState('long');
  const [entry, setEntry] = useState('');
  const [exit, setExit] = useState('');
  const [pnl, setPnl] = useState('');
  const [entries, setEntries] = useState<JournalEntry[]>([]);
  const [loading, setLoading] = useState(false);

  const load = useCallback(() => {
    if (!session?.authenticated) return;
    setLoading(true);
    api
      .get<{ entries: JournalEntry[] }>('/api/journal')
      .then((res) => setEntries(res.entries))
      .catch(() => undefined)
      .finally(() => setLoading(false));
  }, [session?.authenticated]);

  useEffect(load, [load]);

  const add = async () => {
    try {
      await api.post('/api/journal', {
        symbol,
        direction,
        setup: setup || null,
        notes: notes || null,
        entryPrice: entry ? Number(entry) : null,
        exitPrice: exit ? Number(exit) : null,
        pnl: pnl ? Number(pnl) : null,
      });
      setNotes('');
      setSetup('');
      setEntry('');
      setExit('');
      setPnl('');
      load();
    } catch (error) {
      console.error(error);
    }
  };

  if (!session?.authenticated) return <EmptyState title="Sign in to use the journal" hint="Journal entries are private to your account." />;

  return (
    <div className="q-scroll h-full p-2 text-[11px]">
      <div className="grid grid-cols-1 gap-2 lg:grid-cols-[1fr_320px]">
        <div className="rounded-lg border border-[#252d3a]">
          <table className="q-table">
            <thead><tr><th>Date</th><th>Symbol</th><th>Side</th><th>Setup</th><th>Entry</th><th>Exit</th><th>P/L</th><th>R</th><th>Notes</th></tr></thead>
            <tbody>
              {loading && <tr><td colSpan={9} className="py-3 text-center text-slate-500">Loading…</td></tr>}
              {!loading && !entries.length && <tr><td colSpan={9} className="py-3 text-center text-slate-500">No journal entries yet.</td></tr>}
              {entries.map((entry) => (
                <tr key={entry.id}>
                  <td className="text-slate-500">{new Date(entry.created_at).toLocaleDateString()}</td>
                  <td className="text-slate-200">{entry.symbol}</td>
                  <td className={entry.direction === 'long' ? 'q-bull' : 'q-bear'}>{entry.direction}</td>
                  <td className="text-slate-400">{entry.setup ?? '—'}</td>
                  <td className="q-mono">{entry.entry_price ?? '—'}</td>
                  <td className="q-mono">{entry.exit_price ?? '—'}</td>
                  <td className={`q-mono ${(entry.pnl ?? 0) >= 0 ? 'q-bull' : 'q-bear'}`}>{entry.pnl ?? '—'}</td>
                  <td className="q-mono">{entry.r_multiple ?? '—'}</td>
                  <td className="max-w-[220px] truncate text-slate-500">{entry.notes ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="space-y-1.5 rounded-lg border border-[#252d3a] p-2">
          <p className="text-[10px] uppercase tracking-wider text-slate-500">Log a trade · {symbol}</p>
          <div className="grid grid-cols-2 gap-1">
            <select className="q-input px-1.5 py-1 text-[10.5px]" value={direction} onChange={(e) => setDirection(e.target.value)}>
              <option value="long">Long</option>
              <option value="short">Short</option>
            </select>
            <input className="q-input px-1.5 py-1 text-[10.5px]" placeholder="Setup (e.g. BOS retest)" value={setup} onChange={(e) => setSetup(e.target.value)} />
            <input className="q-input px-1.5 py-1 text-[10.5px]" placeholder="Entry" value={entry} onChange={(e) => setEntry(e.target.value)} />
            <input className="q-input px-1.5 py-1 text-[10.5px]" placeholder="Exit" value={exit} onChange={(e) => setExit(e.target.value)} />
          </div>
          <input className="q-input px-1.5 py-1 text-[10.5px]" placeholder="Net P/L" value={pnl} onChange={(e) => setPnl(e.target.value)} />
          <textarea className="q-input px-1.5 py-1 text-[10.5px]" rows={2} placeholder="What did you see? What would you repeat?" value={notes} onChange={(e) => setNotes(e.target.value)} />
          <button type="button" className="q-btn q-btn-primary w-full justify-center" onClick={() => void add()}>Save entry</button>
          <p className="text-[9px] text-slate-600">R multiple is derived from entry/exit/P&L on the server when present.</p>
        </div>
      </div>
    </div>
  );
}
