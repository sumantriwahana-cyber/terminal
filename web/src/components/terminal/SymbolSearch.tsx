'use client';

import { useEffect, useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import { Modal, Spinner, Badge } from '@/components/ui/primitives';
import { api } from '@/lib/client/api';
import type { AssetClass } from '@/types/market';

interface SearchRow {
  symbol: string;
  name: string;
  assetClass: AssetClass;
  exchange: string;
  description: string;
}

const CLASS_LABEL: Record<AssetClass, string> = {
  forex: 'Forex',
  metals: 'Metals',
  indices: 'Indices',
  crypto: 'Crypto',
  stocks: 'Stocks',
  commodities: 'Commodities',
};

export function SymbolSearch({ open, onClose, onSelect }: { open: boolean; onClose: () => void; onSelect: (symbol: string) => void }) {
  const [query, setQuery] = useState('');
  const [rows, setRows] = useState<SearchRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<AssetClass | 'all'>('all');

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoading(true);
    const timer = setTimeout(() => {
      api
        .get<{ results: SearchRow[]; total: number }>(`/api/market/symbols?q=${encodeURIComponent(query)}`)
        .then((res) => {
          if (!cancelled) {
            setRows(res.results);
            setError(null);
          }
        })
        .catch((err: unknown) => {
          if (!cancelled) setError(err instanceof Error ? err.message : 'Search failed');
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
    }, 180);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query, open]);

  const grouped = useMemo(() => {
    const filtered = filter === 'all' ? rows : rows.filter((r) => r.assetClass === filter);
    const groups = new Map<AssetClass, SearchRow[]>();
    for (const row of filtered) {
      const list = groups.get(row.assetClass) ?? [];
      list.push(row);
      groups.set(row.assetClass, list);
    }
    return [...groups.entries()];
  }, [rows, filter]);

  return (
    <Modal open={open} onClose={onClose} title="Symbol search" width={760}>
      <div className="relative mb-3">
        <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
        <input
          autoFocus
          className="q-input pl-8"
          placeholder="Search symbol, name, exchange or asset class (e.g. XAUUSD, gold, bitcoin, IDX)"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>
      <div className="mb-3 flex flex-wrap gap-1">
        {(['all', 'metals', 'forex', 'indices', 'crypto', 'stocks', 'commodities'] as const).map((id) => (
          <button
            key={id}
            type="button"
            className={`q-btn px-2 py-1 text-[10.5px] ${filter === id ? 'border-cyan-500/60 text-cyan-200' : ''}`}
            onClick={() => setFilter(id)}
          >
            {id === 'all' ? 'All assets' : CLASS_LABEL[id]}
          </button>
        ))}
      </div>
      {loading && <Spinner label="Searching instruments…" />}
      {error && <p className="text-[11px] text-rose-300">{error}</p>}
      {!loading && !grouped.length && <p className="p-4 text-center text-[11.5px] text-slate-500">No instruments match “{query}”.</p>}
      <div className="space-y-3">
        {grouped.map(([assetClass, items]) => (
          <div key={assetClass}>
            <p className="mb-1 text-[10px] uppercase tracking-wider text-slate-500">{CLASS_LABEL[assetClass]}</p>
            <div className="grid grid-cols-1 gap-1 sm:grid-cols-2">
              {items.map((row) => (
                <button
                  key={row.symbol}
                  type="button"
                  className="flex items-center justify-between rounded-lg border border-transparent px-2 py-1.5 text-left hover:border-[#252d3a] hover:bg-white/[0.03]"
                  onClick={() => {
                    onSelect(row.symbol);
                    onClose();
                  }}
                >
                  <div className="min-w-0">
                    <p className="truncate text-[12px] font-medium text-slate-200">{row.symbol}</p>
                    <p className="truncate text-[10.5px] text-slate-500">{row.name}</p>
                  </div>
                  <Badge>{row.exchange}</Badge>
                </button>
              ))}
            </div>
          </div>
        ))}
      </div>
    </Modal>
  );
}
