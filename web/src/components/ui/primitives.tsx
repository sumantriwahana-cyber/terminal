'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';

export function Badge({ children, tone = 'neutral', className = '' }: { children: ReactNode; tone?: 'neutral' | 'bull' | 'bear' | 'warn' | 'info'; className?: string }) {
  const tones: Record<string, string> = {
    neutral: 'border-[#252d3a] text-slate-400 bg-white/[0.02]',
    bull: 'border-emerald-500/40 text-emerald-300 bg-emerald-500/10',
    bear: 'border-rose-500/40 text-rose-300 bg-rose-500/10',
    warn: 'border-amber-500/40 text-amber-300 bg-amber-500/10',
    info: 'border-cyan-500/40 text-cyan-300 bg-cyan-500/10',
  };
  return (
    <span className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] uppercase tracking-wider ${tones[tone]} ${className}`}>
      {children}
    </span>
  );
}

export function Spinner({ label }: { label?: string }) {
  return (
    <div className="flex items-center gap-2 text-xs text-slate-400">
      <span className="h-3 w-3 animate-spin rounded-full border-2 border-cyan-400/40 border-t-cyan-400" />
      {label ?? 'Loading…'}
    </div>
  );
}

export function EmptyState({ title, hint, action, icon }: { title: string; hint?: string; action?: ReactNode; icon?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-[#252d3a] p-6 text-center">
      {icon && <div className="text-slate-600">{icon}</div>}
      <p className="text-xs font-medium text-slate-300">{title}</p>
      {hint && <p className="max-w-xs text-[11px] leading-relaxed text-slate-500">{hint}</p>}
      {action}
    </div>
  );
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="rounded-lg border border-rose-500/30 bg-rose-500/5 p-3">
      <p className="text-[11px] leading-relaxed text-rose-300">{message}</p>
      {onRetry && (
        <button type="button" className="q-btn mt-2" onClick={onRetry}>
          Retry
        </button>
      )}
    </div>
  );
}

export function Modal({
  open,
  onClose,
  title,
  children,
  width = 720,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  width?: number;
}) {
  useEffect(() => {
    if (!open) return;
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/60 p-4 pt-16" onClick={onClose}>
      <div
        className="q-glass q-fade-in max-h-[80vh] w-full overflow-hidden rounded-xl shadow-2xl"
        style={{ maxWidth: width }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-[#252d3a] px-4 py-3">
          <h2 className="text-sm font-semibold text-slate-100">{title}</h2>
          <button type="button" className="q-btn" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>
        <div className="q-scroll max-h-[70vh] p-4">{children}</div>
      </div>
    </div>
  );
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-[11px] font-medium text-slate-400">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-[10.5px] text-slate-500">{hint}</span>}
    </label>
  );
}

export function Tabs<T extends string>({
  tabs,
  active,
  onChange,
}: {
  tabs: Array<{ id: T; label: string }>;
  active: T;
  onChange: (id: T) => void;
}) {
  return (
    <div className="flex items-center gap-0.5 overflow-x-auto border-b border-[#252d3a] px-1">
      {tabs.map((tab) => (
        <button
          key={tab.id}
          type="button"
          className="q-tab"
          data-active={active === tab.id}
          onClick={() => onChange(tab.id)}
        >
          {tab.label}
        </button>
      ))}
    </div>
  );
}

export interface ToastMessage {
  id: string;
  tone: 'success' | 'error' | 'info';
  text: string;
}

const toastListeners = new Set<(t: ToastMessage) => void>();

export function toast(text: string, tone: ToastMessage['tone'] = 'info') {
  const message: ToastMessage = { id: Math.random().toString(36).slice(2), tone, text };
  toastListeners.forEach((listener) => listener(message));
}

export function Toaster() {
  const [items, setItems] = useState<ToastMessage[]>([]);
  const timers = useRef<Array<ReturnType<typeof setTimeout>>>([]);

  useEffect(() => {
    const listener = (message: ToastMessage) => {
      setItems((prev) => [...prev.slice(-3), message]);
      const timer = setTimeout(() => setItems((prev) => prev.filter((i) => i.id !== message.id)), 4500);
      timers.current.push(timer);
    };
    toastListeners.add(listener);
    return () => {
      toastListeners.delete(listener);
      timers.current.forEach(clearTimeout);
    };
  }, []);

  return (
    <div className="pointer-events-none fixed bottom-4 right-4 z-[60] flex w-80 flex-col gap-2">
      {items.map((item) => (
        <div
          key={item.id}
          className={`q-fade-in rounded-lg border px-3 py-2 text-[11.5px] leading-relaxed shadow-xl ${
            item.tone === 'error'
              ? 'border-rose-500/40 bg-rose-950/80 text-rose-200'
              : item.tone === 'success'
                ? 'border-emerald-500/40 bg-emerald-950/80 text-emerald-200'
                : 'border-[#252d3a] bg-[#111722]/95 text-slate-200'
          }`}
        >
          {item.text}
        </div>
      ))}
    </div>
  );
}

export function StatusDot({ ok }: { ok: boolean }) {
  return <span className={`inline-block h-1.5 w-1.5 rounded-full ${ok ? 'bg-emerald-400' : 'bg-rose-400'}`} />;
}

export function PriceText({ value, digits = 5 }: { value: number | null | undefined; digits?: number }) {
  if (value === null || value === undefined || !Number.isFinite(value)) return <span className="text-slate-600">—</span>;
  return <span className="q-mono">{value.toFixed(digits)}</span>;
}

export function ChangeText({ value, suffix = '%' }: { value: number | null | undefined; suffix?: string }) {
  if (value === null || value === undefined || !Number.isFinite(value)) return <span className="text-slate-600">—</span>;
  return (
    <span className={`q-mono ${value >= 0 ? 'q-bull' : 'q-bear'}`}>
      {value >= 0 ? '+' : ''}
      {value.toFixed(2)}
      {suffix}
    </span>
  );
}
