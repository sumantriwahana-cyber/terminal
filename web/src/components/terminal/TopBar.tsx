'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { ChevronDown, Maximize2, Redo2, Save, Settings, Undo2, User } from 'lucide-react';
import { TIMEFRAMES, TIMEFRAME_GROUPS } from '@/lib/market/timeframes';
import { CHART_TYPES, useTerminalStore, type ChartTypeId } from '@/stores/terminal';
import { Badge, toast } from '@/components/ui/primitives';
import { useAuth } from '@/components/providers';
import { api } from '@/lib/client/api';
import type { Timeframe } from '@/types/market';

interface Props {
  onOpenSymbolSearch: () => void;
  onOpenIndicators: () => void;
  onOpenSettings: () => void;
  onOpenAlerts: () => void;
  onOpenAi: () => void;
  dataStatus?: string;
}

export function TopBar({ onOpenSymbolSearch, onOpenIndicators, onOpenSettings, onOpenAlerts, onOpenAi, dataStatus }: Props) {
  const { symbol, timeframe, chartType, setTimeframe, setChartType, favoriteTimeframes } = useTerminalStore();
  const { session, logout } = useAuth();
  const [tfOpen, setTfOpen] = useState(false);
  const [ctOpen, setCtOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const close = () => {
      setTfOpen(false);
      setCtOpen(false);
      setProfileOpen(false);
    };
    window.addEventListener('click', close);
    return () => window.removeEventListener('click', close);
  }, []);

  const saveLayout = async () => {
    setSaving(true);
    try {
      const state = useTerminalStore.getState();
      await api.post('/api/layouts', {
        name: `${state.symbol} ${state.timeframe} layout`,
        config: {
          charts: [{ symbol: state.symbol, timeframe: state.timeframe, indicators: state.indicators }],
          chartType: state.chartType,
          drawings: state.drawings,
        },
      });
      toast('Layout saved to your account', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not save layout', 'error');
    } finally {
      setSaving(false);
    }
  };

  const toggleFullscreen = () => {
    if (!document.fullscreenElement) void document.documentElement.requestFullscreen();
    else void document.exitFullscreen();
  };

  const plan = session?.user?.plan ?? 'free';

  return (
    <header className="flex h-11 shrink-0 items-center gap-1.5 border-b border-[#252d3a] bg-[#0d1219] px-2">
      <Link href="/" className="mr-1 flex items-center gap-2 px-1">
        <span className="grid h-6 w-6 place-items-center rounded bg-gradient-to-br from-cyan-400 to-cyan-700 text-[10px] font-bold text-slate-950">Q</span>
        <span className="hidden text-[11px] font-semibold tracking-wide text-slate-200 sm:block">QUANTUM AI</span>
      </Link>

      {/* Symbol selector */}
      <button type="button" className="q-btn min-w-[110px] justify-between" onClick={onOpenSymbolSearch}>
        <span className="font-semibold tracking-wide">{symbol}</span>
        <ChevronDown size={12} />
      </button>

      {/* Timeframe selector */}
      <div className="relative" onClick={(e) => e.stopPropagation()}>
        <button type="button" className="q-btn min-w-[62px] justify-between" onClick={() => { setTfOpen((v) => !v); setCtOpen(false); }}>
          {timeframe}
          <ChevronDown size={12} />
        </button>
        {tfOpen && (
          <div className="q-glass q-fade-in absolute left-0 top-9 z-50 w-64 rounded-lg p-2 shadow-2xl">
            <div className="mb-2 flex flex-wrap gap-1">
              {favoriteTimeframes.map((tf) => (
                <button key={tf} type="button" className="q-btn px-2 py-1 text-[10.5px]" data-active={tf === timeframe} onClick={() => { setTimeframe(tf as Timeframe); setTfOpen(false); }}>
                  {tf}
                </button>
              ))}
            </div>
            {TIMEFRAME_GROUPS.map((group) => (
              <div key={group.label} className="mb-2">
                <p className="mb-1 px-1 text-[9.5px] uppercase tracking-wider text-slate-500">{group.label}</p>
                <div className="flex flex-wrap gap-1">
                  {TIMEFRAMES.filter((t) => group.ids.includes(t.id)).map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      className={`q-btn px-2 py-1 text-[10.5px] ${t.id === timeframe ? 'border-cyan-500/60 text-cyan-200' : ''}`}
                      onClick={() => { setTimeframe(t.id); setTfOpen(false); }}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>
              </div>
            ))}
            <p className="px-1 pt-1 text-[9.5px] leading-relaxed text-slate-500">
              Sub-minute timeframes require a provider that streams second data (simulated feed or MT5).
            </p>
          </div>
        )}
      </div>

      {/* Chart type */}
      <div className="relative" onClick={(e) => e.stopPropagation()}>
        <button type="button" className="q-btn min-w-[92px] justify-between" onClick={() => { setCtOpen((v) => !v); setTfOpen(false); }}>
          {CHART_TYPES.find((c) => c.id === chartType)?.label ?? 'Candles'}
          <ChevronDown size={12} />
        </button>
        {ctOpen && (
          <div className="q-glass q-fade-in absolute left-0 top-9 z-50 w-56 rounded-lg p-1.5 shadow-2xl">
            {CHART_TYPES.map((type) => (
              <button
                key={type.id}
                type="button"
                disabled={!type.implemented}
                title={type.implemented ? undefined : `${type.note} — not implemented yet`}
                className={`flex w-full items-center justify-between rounded px-2 py-1.5 text-[11.5px] ${
                  type.implemented ? 'hover:bg-white/5 text-slate-200' : 'cursor-not-allowed text-slate-600'
                } ${type.id === chartType ? 'bg-cyan-500/10 text-cyan-200' : ''}`}
                onClick={() => { if (type.implemented) { setChartType(type.id as ChartTypeId); setCtOpen(false); } }}
              >
                {type.label}
                {!type.implemented && <span className="text-[9px] uppercase tracking-wider">soon</span>}
              </button>
            ))}
          </div>
        )}
      </div>

      <button type="button" className="q-btn" onClick={onOpenIndicators}>
        Indicators <ChevronDown size={12} />
      </button>
      <button type="button" className="q-btn hidden md:inline-flex" onClick={onOpenAlerts}>Alert</button>
      {dataStatus && (
        <span className="hidden items-center gap-1 rounded border border-[#252d3a] px-1.5 py-0.5 text-[9px] uppercase tracking-wider text-slate-400 lg:inline-flex">
          <span className={`h-1.5 w-1.5 rounded-full ${dataStatus === 'LIVE' ? 'bg-emerald-400' : dataStatus === 'SIMULATED' ? 'bg-fuchsia-400' : 'bg-amber-400'}`} />
          {dataStatus}
        </span>
      )}

      <div className="ml-auto flex items-center gap-1">
        <button type="button" className="q-btn hidden lg:inline-flex" title="Replay is not implemented yet" disabled>
          Replay
        </button>
        <button type="button" className="q-btn hidden lg:inline-flex" title="Undo (drawing history)" disabled><Undo2 size={12} /></button>
        <button type="button" className="q-btn hidden lg:inline-flex" title="Redo (drawing history)" disabled><Redo2 size={12} /></button>
        <button type="button" className="q-btn" onClick={saveLayout} disabled={saving} title="Save layout to your account">
          <Save size={12} /> <span className="hidden sm:inline">{saving ? 'Saving…' : 'Save'}</span>
        </button>
        <button type="button" className="q-btn" onClick={toggleFullscreen} title="Fullscreen"><Maximize2 size={12} /></button>
        <button type="button" className="q-btn" onClick={onOpenSettings} title="Settings"><Settings size={12} /></button>
        <button type="button" className="q-btn hidden lg:inline-flex" onClick={onOpenAi}>AI</button>

        <div className="relative ml-1" onClick={(e) => e.stopPropagation()}>
          <button type="button" className="q-btn gap-1.5" onClick={() => setProfileOpen((v) => !v)}>
            <User size={12} />
            <span className="hidden max-w-[90px] truncate md:inline">{session?.user?.name || session?.user?.email || 'Guest'}</span>
            <Badge tone={plan === 'free' ? 'neutral' : plan === 'admin' ? 'info' : 'bull'}>{plan}</Badge>
          </button>
          {profileOpen && (
            <div className="q-glass q-fade-in absolute right-0 top-9 z-50 w-56 rounded-lg p-2 text-[11.5px] shadow-2xl">
              {session?.authenticated ? (
                <>
                  <p className="truncate px-1 pb-1 text-slate-300">{session.user?.email}</p>
                  <p className="px-1 pb-2 text-[10px] uppercase tracking-wider text-slate-500">{session.user?.role} · {plan}</p>
                  <Link href="/account" className="block rounded px-2 py-1.5 text-slate-300 hover:bg-white/5">Account settings</Link>
                  <Link href="/pricing" className="block rounded px-2 py-1.5 text-cyan-300 hover:bg-white/5">Upgrade membership</Link>
                  {['admin', 'super_admin', 'support'].includes(session.user?.role ?? '') && (
                    <Link href="/admin" className="block rounded px-2 py-1.5 text-slate-300 hover:bg-white/5">Admin console</Link>
                  )}
                  <button
                    type="button"
                    className="mt-1 w-full rounded border-t border-[#252d3a] px-2 py-1.5 text-left text-rose-300 hover:bg-rose-500/10"
                    onClick={() => { void logout(); }}
                  >
                    Sign out
                  </button>
                </>
              ) : (
                <>
                  <Link href="/login" className="block rounded px-2 py-1.5 text-slate-200 hover:bg-white/5">Sign in</Link>
                  <Link href="/register" className="block rounded px-2 py-1.5 text-cyan-300 hover:bg-white/5">Create account</Link>
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
