'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Plus, RefreshCw, Trash2 } from 'lucide-react';
import { api } from '@/lib/client/api';
import { useTerminalStore } from '@/stores/terminal';
import { Badge, ChangeText, EmptyState, ErrorState, Field, PriceText, Spinner, toast } from '@/components/ui/primitives';
import { useAuth } from '@/components/providers';
import { getSymbol } from '@/lib/market/catalog';
import type { Quote } from '@/types/market';

interface WatchlistItem {
  symbol: string;
  quote: Quote | null;
}
interface Watchlist {
  id: string;
  name: string;
  items: WatchlistItem[];
}

export function WatchlistPanel() {
  const { session } = useAuth();
  const { symbol, setSymbol } = useTerminalStore();
  const queryClient = useQueryClient();
  const [newList, setNewList] = useState('');

  const query = useQuery({
    queryKey: ['watchlists'],
    queryFn: () => api.get<{ watchlists: Watchlist[]; limits: { maxWatchlists: number; maxWatchlistSymbols: number } }>('/api/watchlists'),
    enabled: Boolean(session?.authenticated),
    refetchInterval: 7000,
  });

  const addSymbol = useMutation({
    mutationFn: (listId: string) => api.post(`/api/watchlists/${listId}`, { action: 'add', symbol }),
    onSuccess: () => {
      toast(`${symbol} added to watchlist`, 'success');
      void queryClient.invalidateQueries({ queryKey: ['watchlists'] });
    },
    onError: (err: Error) => toast(err.message, 'error'),
  });

  const removeSymbol = useMutation({
    mutationFn: ({ listId, sym }: { listId: string; sym: string }) => api.post(`/api/watchlists/${listId}`, { action: 'remove', symbol: sym }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['watchlists'] }),
    onError: (err: Error) => toast(err.message, 'error'),
  });

  const createList = useMutation({
    mutationFn: (name: string) => api.post('/api/watchlists', { name }),
    onSuccess: () => {
      setNewList('');
      void queryClient.invalidateQueries({ queryKey: ['watchlists'] });
    },
    onError: (err: Error) => toast(err.message, 'error'),
  });

  if (!session?.authenticated) {
    return (
      <EmptyState
        title="Sign in to use watchlists"
        hint="Watchlists, alerts and layouts are stored per member account with server-side plan limits."
        action={<a className="q-btn q-btn-primary mt-2" href="/login">Sign in</a>}
      />
    );
  }
  if (query.isLoading) return <div className="p-3"><Spinner label="Loading watchlist…" /></div>;
  if (query.error) return <div className="p-3"><ErrorState message={(query.error as Error).message} onRetry={() => void query.refetch()} /></div>;

  const lists = query.data?.watchlists ?? [];

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-1 border-b border-[#252d3a] p-1.5">
        <button type="button" className="q-btn flex-1 justify-center border-cyan-500/40 text-cyan-200" onClick={() => lists[0] && addSymbol.mutate(lists[0].id)} disabled={!lists.length}>
          <Plus size={11} /> Add {symbol}
        </button>
        <button type="button" className="q-btn" onClick={() => void query.refetch()} title="Refresh quotes"><RefreshCw size={11} /></button>
      </div>
      <div className="q-scroll flex-1">
        {lists.map((list) => (
          <div key={list.id} className="border-b border-[#1b2230]">
            <div className="flex items-center justify-between px-2 py-1">
              <p className="text-[10px] uppercase tracking-wider text-slate-500">{list.name}</p>
              <span className="text-[9.5px] text-slate-600">{list.items.length}</span>
            </div>
            {!list.items.length && <p className="px-2 pb-2 text-[11px] text-slate-600">Empty — add the current chart symbol.</p>}
            {list.items.map((item) => {
              const meta = getSymbol(item.symbol);
              const digits = meta?.digits ?? 5;
              return (
                <div
                  key={item.symbol}
                  className={`group flex cursor-pointer items-center justify-between px-2 py-1 text-[11.5px] hover:bg-white/[0.04] ${item.symbol === symbol ? 'bg-cyan-500/[0.07]' : ''}`}
                  onClick={() => setSymbol(item.symbol)}
                >
                  <div className="min-w-0">
                    <p className="truncate text-slate-200">{item.symbol}</p>
                    <p className="truncate text-[9.5px] text-slate-500">{meta?.name}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <div className="text-right">
                      <PriceText value={item.quote?.bid ?? null} digits={digits} />
                      <div className="text-[9.5px]"><ChangeText value={item.quote?.changePercent} /></div>
                    </div>
                    <button
                      type="button"
                      className="opacity-0 transition group-hover:opacity-100"
                      onClick={(e) => { e.stopPropagation(); removeSymbol.mutate({ listId: list.id, sym: item.symbol }); }}
                      title="Remove"
                    >
                      <Trash2 size={11} className="text-slate-500 hover:text-rose-400" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        ))}
      </div>
      <div className="border-t border-[#252d3a] p-1.5">
        <Field label="New watchlist">
          <div className="flex gap-1">
            <input className="q-input px-2 py-1 text-[11px]" value={newList} onChange={(e) => setNewList(e.target.value)} placeholder="Scalping" />
            <button type="button" className="q-btn" disabled={!newList.trim()} onClick={() => createList.mutate(newList.trim())}>Create</button>
          </div>
        </Field>
        <p className="mt-1 text-[9.5px] text-slate-600">Limit: {query.data?.limits.maxWatchlists} lists / {query.data?.limits.maxWatchlistSymbols} symbols per list.</p>
      </div>
    </div>
  );
}

interface ProviderRow {
  id: string;
  label: string;
  configured: boolean;
  status: string;
  inChain: boolean;
  notes: string;
}

export function InfoPanel() {
  const { symbol } = useTerminalStore();
  const meta = getSymbol(symbol);
  const quoteQuery = useQuery({
    queryKey: ['quote', symbol],
    queryFn: () => api.get<{ quote: Quote; warnings: string[] }>(`/api/market/quote?symbol=${encodeURIComponent(symbol)}`),
    refetchInterval: 5000,
  });
  const providersQuery = useQuery({
    queryKey: ['providers'],
    queryFn: () => api.get<{ chain: string[]; providers: ProviderRow[]; mt5Gateway: { reachable: boolean; connected: boolean; message: string; latencyMs: number } }>('/api/market/providers'),
    refetchInterval: 30000,
  });

  const quote = quoteQuery.data?.quote;

  return (
    <div className="q-scroll h-full space-y-3 p-2 text-[11.5px]">
      <section>
        <div className="mb-1 flex items-center justify-between">
          <h3 className="text-[12px] font-semibold text-slate-200">{symbol}</h3>
          {quote && <Badge tone={quote.status === 'SIMULATED' ? 'warn' : 'info'}>{quote.status}</Badge>}
        </div>
        <p className="mb-2 text-[10.5px] text-slate-500">{meta?.description}</p>
        {quote ? (
          <div className="grid grid-cols-2 gap-1.5">
            <Stat label="Bid" value={<PriceText value={quote.bid} digits={meta?.digits} />} />
            <Stat label="Ask" value={<PriceText value={quote.ask} digits={meta?.digits} />} />
            <Stat label="Last" value={<PriceText value={quote.last} digits={meta?.digits} />} />
            <Stat label="Spread" value={<PriceText value={quote.spread} digits={meta?.digits} />} />
            <Stat label="Day high" value={<PriceText value={quote.high} digits={meta?.digits} />} />
            <Stat label="Day low" value={<PriceText value={quote.low} digits={meta?.digits} />} />
            <Stat label="Change" value={<ChangeText value={quote.changePercent} />} />
            <Stat label="Volume" value={<span className="q-mono">{Math.round(quote.volume).toLocaleString()}</span>} />
          </div>
        ) : quoteQuery.isLoading ? <Spinner label="Fetching quote…" /> : <p className="text-[11px] text-rose-300">{(quoteQuery.error as Error)?.message ?? 'No quote'}</p>}
        {quote && <p className="mt-1.5 text-[9.5px] text-slate-500">Source: {quote.source} · {new Date(quote.time).toLocaleTimeString()}</p>}
      </section>

      <section>
        <h4 className="mb-1 text-[10px] uppercase tracking-wider text-slate-500">Contract specification</h4>
        <dl className="space-y-0.5 text-[10.5px]">
          {[
            ['Asset class', meta?.assetClass],
            ['Exchange', meta?.exchange],
            ['Currency', meta?.currency],
            ['Digits', meta?.digits],
            ['Tick size', meta?.tickSize],
            ['Contract size', meta?.contractSize],
            ['Session', meta?.session],
            ['Trades weekend', meta?.tradesWeekend ? 'yes' : 'no'],
          ].map(([label, value]) => (
            <div key={String(label)} className="flex justify-between gap-2">
              <dt className="text-slate-500">{label}</dt>
              <dd className="q-mono text-right text-slate-300">{String(value)}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section>
        <h4 className="mb-1 text-[10px] uppercase tracking-wider text-slate-500">Market data providers</h4>
        {providersQuery.isLoading && <Spinner />}
        <ul className="space-y-1">
          {providersQuery.data?.providers.map((p) => (
            <li key={p.id} className="rounded border border-[#252d3a]/60 p-1.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] text-slate-300">{p.label}</span>
                <Badge tone={p.inChain ? (p.configured ? 'bull' : 'warn') : 'neutral'}>
                  {p.inChain ? (p.configured ? p.status : 'no key') : 'idle'}
                </Badge>
              </div>
              <p className="mt-0.5 line-clamp-2 text-[9.5px] leading-snug text-slate-500">{p.notes}</p>
            </li>
          ))}
        </ul>
        <p className="mt-1 text-[9.5px] text-slate-600">Active chain: {providersQuery.data?.chain.join(' → ')}</p>
      </section>

      <section>
        <h4 className="mb-1 text-[10px] uppercase tracking-wider text-slate-500">MT5 gateway</h4>
        <div className="rounded border border-[#252d3a]/60 p-1.5 text-[10.5px]">
          {providersQuery.data ? (
            <>
              <p className="text-slate-300">
                {providersQuery.data.mt5Gateway.reachable ? 'Reachable' : 'Not reachable'} ·{' '}
                {providersQuery.data.mt5Gateway.connected ? 'terminal connected' : 'terminal not connected'}
              </p>
              <p className="text-slate-500">{providersQuery.data.mt5Gateway.message}</p>
            </>
          ) : (
            <Spinner />
          )}
          <a href="/status" className="mt-1 inline-block text-cyan-300 hover:underline">Implementation status →</a>
        </div>
      </section>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="rounded border border-[#252d3a]/60 px-1.5 py-1">
      <p className="text-[9px] uppercase tracking-wider text-slate-500">{label}</p>
      <p className="text-[11.5px] text-slate-200">{value}</p>
    </div>
  );
}

interface AlertRow {
  id: string;
  symbol: string;
  kind: string;
  label: string;
  status: string;
  frequency: string;
  trigger_count: number;
  last_triggered_at: number | null;
}

export function AlertsPanel() {
  const { session } = useAuth();
  const { symbol } = useTerminalStore();
  const [kind, setKind] = useState('price_above');
  const [value, setValue] = useState('');
  const [signalAction, setSignalAction] = useState('STRONG_BUY');
  const queryClient = useQueryClient();

  const lists = useQuery({
    queryKey: ['alerts'],
    queryFn: () => api.get<{ alerts: AlertRow[]; kinds: Array<{ id: string; label: string; requiresValue: boolean }>; channels: Record<string, string> }>('/api/alerts'),
    enabled: Boolean(session?.authenticated),
  });

  const events = useQuery({
    queryKey: ['alert-events'],
    queryFn: () => api.get<{ events: Array<{ id: string; message: string; triggered_at: number }>; sync: { evaluated: number; triggered: unknown[] } }>('/api/alerts/events'),
    enabled: Boolean(session?.authenticated),
    refetchInterval: 20000,
  });

  const create = useMutation({
    mutationFn: () =>
      api.post('/api/alerts', {
        symbol,
        kind,
        value:
          kind === 'signal_action'
            ? signalAction
            : value
              ? Number(value)
              : undefined,
        timeframe: 'M15',
      }),
    onSuccess: () => {
      toast('Alert created — evaluated server-side', 'success');
      setValue('');
      void queryClient.invalidateQueries({ queryKey: ['alerts'] });
    },
    onError: (err: Error) => toast(err.message, 'error'),
  });

  const remove = useMutation({
    mutationFn: (id: string) => api.delete(`/api/alerts/${id}`),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['alerts'] }),
    onError: (err: Error) => toast(err.message, 'error'),
  });

  if (!session?.authenticated) return <EmptyState title="Sign in to create alerts" hint="Alerts are evaluated on the server against provider data and stored per account." />;

  const requiresValue = lists.data?.kinds.find((k) => k.id === kind)?.requiresValue;

  return (
    <div className="q-scroll h-full space-y-2 p-2 text-[11.5px]">
      <div className="rounded-lg border border-[#252d3a] p-2">
        <p className="mb-1.5 text-[10px] uppercase tracking-wider text-slate-500">New alert · {symbol}</p>
        <div className="space-y-1.5">
          <select className="q-input px-2 py-1 text-[11px]" value={kind} onChange={(e) => setKind(e.target.value)}>
            {lists.data?.kinds.map((k) => <option key={k.id} value={k.id}>{k.label}</option>)}
          </select>
          {kind === 'signal_action' ? (
            <select className="q-input px-2 py-1 text-[11px]" value={signalAction} onChange={(e) => setSignalAction(e.target.value)}>
              {['STRONG_BUY', 'BUY', 'HOLD', 'SELL', 'STRONG_SELL'].map((action) => (
                <option key={action} value={action}>{action.replace('_', ' ')}</option>
              ))}
            </select>
          ) : requiresValue ? (
            <input className="q-input px-2 py-1 text-[11px]" placeholder="Level / threshold" value={value} onChange={(e) => setValue(e.target.value)} inputMode="decimal" />
          ) : null}
          <button type="button" className="q-btn q-btn-primary w-full justify-center" onClick={() => create.mutate()} disabled={create.isPending || (requiresValue && !value)}>
            {create.isPending ? 'Creating…' : 'Create alert'}
          </button>
        </div>
      </div>

      <div>
        <p className="mb-1 text-[10px] uppercase tracking-wider text-slate-500">Active alerts</p>
        {lists.isLoading && <Spinner />}
        {!lists.isLoading && !lists.data?.alerts.length && <p className="text-[11px] text-slate-500">No alerts configured.</p>}
        <div className="space-y-1">
          {lists.data?.alerts.map((alert) => (
            <div key={alert.id} className="flex items-center justify-between rounded border border-[#252d3a]/60 px-2 py-1">
              <div className="min-w-0">
                <p className="truncate text-[11px] text-slate-200">{alert.label}</p>
                <p className="text-[9.5px] text-slate-500">{alert.frequency} · triggered {alert.trigger_count}×</p>
              </div>
              <div className="flex items-center gap-1">
                <Badge tone={alert.status === 'active' ? 'bull' : alert.status === 'triggered' ? 'info' : 'neutral'}>{alert.status}</Badge>
                <button type="button" onClick={() => remove.mutate(alert.id)} className="text-slate-500 hover:text-rose-400"><Trash2 size={11} /></button>
              </div>
            </div>
          ))}
        </div>
      </div>

      <div>
        <p className="mb-1 text-[10px] uppercase tracking-wider text-slate-500">Recent triggers</p>
        {!events.data?.events.length && <p className="text-[11px] text-slate-500">Nothing triggered yet.</p>}
        <ul className="space-y-1">
          {events.data?.events.map((event) => (
            <li key={event.id} className="rounded border border-[#252d3a]/60 px-2 py-1 text-[10.5px] text-slate-300">
              {event.message}
              <span className="ml-1 text-slate-600">{new Date(event.triggered_at).toLocaleTimeString()}</span>
            </li>
          ))}
        </ul>
      </div>

      <div className="rounded border border-amber-500/20 bg-amber-500/5 p-2 text-[10px] leading-relaxed text-amber-200/90">
        Delivery channels in this build: in-app + webhook signature. Email, Telegram and WhatsApp delivery are
        <strong> not implemented</strong> — the platform will not claim otherwise.
      </div>
    </div>
  );
}
