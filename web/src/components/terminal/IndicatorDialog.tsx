'use client';

import { useEffect, useMemo, useState } from 'react';
import { Search, Trash2 } from 'lucide-react';
import { Modal, Field, Badge, Spinner, toast } from '@/components/ui/primitives';
import { api } from '@/lib/client/api';
import { useTerminalStore } from '@/stores/terminal';

interface CatalogIndicator {
  id: string;
  name: string;
  shortName: string;
  category: string;
  description: string;
  placement: 'overlay' | 'pane';
  mt5Equivalent?: string;
  params: Array<{ key: string; label: string; type: string; default: number | string | boolean; min?: number; max?: number; step?: number; options?: Array<{ value: string; label: string }> }>;
}

export function IndicatorDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { indicators, addIndicator, removeIndicator, updateIndicator, toggleIndicator } = useTerminalStore();
  const [catalog, setCatalog] = useState<CatalogIndicator[]>([]);
  const [loading, setLoading] = useState(false);
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('all');
  const [editing, setEditing] = useState<string | null>(null);

  useEffect(() => {
    if (!open || catalog.length) return;
    setLoading(true);
    api
      .get<{ indicators: CatalogIndicator[]; count: number }>('/api/indicators')
      .then((res) => setCatalog(res.indicators))
      .catch((err: unknown) => toast(err instanceof Error ? err.message : 'Failed to load indicator catalog', 'error'))
      .finally(() => setLoading(false));
  }, [open, catalog.length]);

  const categories = useMemo(() => ['all', ...new Set(catalog.map((c) => c.category))], [catalog]);
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return catalog.filter(
      (c) => (category === 'all' || c.category === category) &&
        (!q || c.name.toLowerCase().includes(q) || c.shortName.toLowerCase().includes(q) || (c.mt5Equivalent ?? '').toLowerCase().includes(q)),
    );
  }, [catalog, query, category]);

  const activeIds = new Set(indicators.map((i) => i.indicatorId));

  return (
    <Modal open={open} onClose={onClose} title="Indicators" width={900}>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-[1fr_300px]">
        <div>
          <div className="relative mb-2">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
            <input className="q-input pl-8" placeholder="Search indicators (RSI, ichimoku, supertrend, MT5 name…)" value={query} onChange={(e) => setQuery(e.target.value)} />
          </div>
          <div className="mb-2 flex flex-wrap gap-1">
            {categories.map((cat) => (
              <button key={cat} type="button" className={`q-btn px-2 py-1 text-[10px] ${category === cat ? 'border-cyan-500/60 text-cyan-200' : ''}`} onClick={() => setCategory(cat)}>
                {cat}
              </button>
            ))}
          </div>
          {loading && <Spinner label="Loading indicator registry…" />}
          <div className="q-scroll max-h-[42vh] space-y-1 pr-1">
            {filtered.map((indicator) => {
              const added = activeIds.has(indicator.id);
              return (
                <div key={indicator.id} className="flex items-start justify-between gap-2 rounded-lg border border-[#252d3a]/60 px-2 py-1.5">
                  <div className="min-w-0">
                    <p className="flex items-center gap-1.5 text-[12px] font-medium text-slate-200">
                      {indicator.name}
                      <Badge>{indicator.placement}</Badge>
                      {indicator.mt5Equivalent && <Badge tone="info">MT5</Badge>}
                    </p>
                    <p className="line-clamp-2 text-[10.5px] leading-snug text-slate-500">{indicator.description}</p>
                  </div>
                  <button
                    type="button"
                    className={`q-btn shrink-0 ${added ? 'border-rose-500/40 text-rose-300' : 'border-cyan-500/40 text-cyan-200'}`}
                    onClick={() => {
                      if (added) {
                        const instance = indicators.find((i) => i.indicatorId === indicator.id);
                        if (instance) removeIndicator(instance.uid);
                      } else {
                        const params: Record<string, number | string | boolean> = {};
                        indicator.params.forEach((p) => { params[p.key] = p.default; });
                        addIndicator(indicator.id, params);
                        toast(`${indicator.name} added`, 'success');
                      }
                    }}
                  >
                    {added ? 'Remove' : 'Add'}
                  </button>
                </div>
              );
            })}
            {!loading && !filtered.length && <p className="p-4 text-center text-[11.5px] text-slate-500">No indicator matches this search.</p>}
          </div>
        </div>

        <div className="rounded-lg border border-[#252d3a] bg-[#0d1420] p-2">
          <p className="mb-2 text-[10px] uppercase tracking-wider text-slate-500">Active on chart ({indicators.length})</p>
          <div className="q-scroll max-h-[42vh] space-y-1.5">
            {!indicators.length && <p className="p-2 text-[11px] text-slate-500">No indicators yet.</p>}
            {indicators.map((instance) => {
              const def = catalog.find((c) => c.id === instance.indicatorId);
              return (
                <div key={instance.uid} className="rounded border border-[#252d3a]/70 p-1.5">
                  <div className="flex items-center justify-between gap-1">
                    <button type="button" className="truncate text-left text-[11.5px] text-slate-200" onClick={() => toggleIndicator(instance.uid)}>
                      <span className={instance.visible ? '' : 'text-slate-500 line-through'}>{def?.name ?? instance.indicatorId}</span>
                    </button>
                    <div className="flex items-center gap-1">
                      <button type="button" className="q-btn px-1.5 py-0.5 text-[9.5px]" onClick={() => setEditing(editing === instance.uid ? null : instance.uid)}>
                        {editing === instance.uid ? 'Close' : 'Settings'}
                      </button>
                      <button type="button" className="q-btn px-1.5 py-0.5 text-[9.5px] text-rose-300" onClick={() => removeIndicator(instance.uid)}>
                        <Trash2 size={10} />
                      </button>
                    </div>
                  </div>
                  {editing === instance.uid && def && (
                    <div className="mt-1.5 space-y-1.5 border-t border-[#252d3a] pt-1.5">
                      {def.params.map((param) => (
                        <Field key={param.key} label={param.label}>
                          {param.type === 'number' ? (
                            <input
                              type="number"
                              className="q-input px-2 py-1 text-[11px]"
                              value={Number(instance.params[param.key] ?? param.default)}
                              min={param.min}
                              max={param.max}
                              step={param.step}
                              onChange={(e) => updateIndicator(instance.uid, { [param.key]: Number(e.target.value) })}
                            />
                          ) : param.type === 'boolean' ? (
                            <input
                              type="checkbox"
                              className="h-4 w-4 accent-cyan-500"
                              checked={Boolean(instance.params[param.key] ?? param.default)}
                              onChange={(e) => updateIndicator(instance.uid, { [param.key]: e.target.checked })}
                            />
                          ) : param.options?.length ? (
                            <select
                              className="q-input px-2 py-1 text-[11px]"
                              value={String(instance.params[param.key] ?? param.default)}
                              onChange={(e) => updateIndicator(instance.uid, { [param.key]: e.target.value })}
                            >
                              {param.options.map((opt) => (
                                <option key={opt.value} value={opt.value}>{opt.label}</option>
                              ))}
                            </select>
                          ) : (
                            <input
                              className="q-input px-2 py-1 text-[11px]"
                              value={String(instance.params[param.key] ?? param.default)}
                              onChange={(e) => updateIndicator(instance.uid, { [param.key]: e.target.value })}
                            />
                          )}
                        </Field>
                      ))}
                      {!def.params.length && <p className="text-[10px] text-slate-500">This indicator has no configurable inputs.</p>}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </Modal>
  );
}
