'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useState } from 'react';
import { api } from '@/lib/client/api';
import { useAuth } from '@/components/providers';
import { Badge, EmptyState, Spinner, toast } from '@/components/ui/primitives';

interface StatsResponse {
  users: { total: number; planDistribution: Array<{ plan: string; c: number }>; activeSubscriptions: number; newToday: { c: number } | null; signupsLast30Days: Array<{ day: string; c: number }> };
  revenue: { lifetimePaidAmount: number; currency: string };
  usage: { aiAnalysesToday: number; backtestsToday: number; activeAlerts: number; watchlists: number; openPaperPositions: number };
  platform: { indicators: number; executionMode: string; liveExecutionEnabled: boolean };
  auditTrail: Array<{ id: string; action: string; actor_email: string | null; target: string | null; created_at: number }>;
}

interface AdminUser {
  id: string;
  email: string;
  name: string;
  role: string;
  plan: string;
  email_verified: number;
  banned: number;
  created_at: number;
}

const TABS = ['overview', 'users', 'audit', 'flags'] as const;
type Tab = (typeof TABS)[number];

export default function AdminPage() {
  const { session, loading } = useAuth();
  const [tab, setTab] = useState<Tab>('overview');
  const isAdmin = session?.user?.role === 'admin' || session?.user?.role === 'super_admin';

  if (loading) return <main className="flex min-h-[100dvh] items-center justify-center bg-[#0b0e14]"><Spinner label="Checking access…" /></main>;
  if (!session?.authenticated || !isAdmin) {
    return (
      <main className="flex min-h-[100dvh] items-center justify-center bg-[#0b0e14] p-4">
        <div className="q-panel max-w-sm p-4">
          <EmptyState
            title="Administrator access required"
            hint="The admin console is gated by role on the server; this page never relies on hiding the button."
            action={<Link href="/terminal" className="q-btn mt-2">Back to terminal</Link>}
          />
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-[100dvh] bg-[#0b0e14] px-4 py-5 text-slate-300">
      <div className="mx-auto max-w-5xl">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-[10px] uppercase tracking-[0.3em] text-cyan-400/80">Console</p>
            <h1 className="text-lg font-semibold text-slate-100">Administration</h1>
          </div>
          <div className="flex gap-1">
            <Link href="/terminal" className="q-btn">Terminal</Link>
            <Link href="/status" className="q-btn">Status</Link>
          </div>
        </div>
        <div className="mb-3 flex gap-1 border-b border-[#252d3a]">
          {TABS.map((id) => (
            <button key={id} type="button" className={`q-tab capitalize ${tab === id ? 'text-cyan-200' : ''}`} onClick={() => setTab(id)}>{id}</button>
          ))}
        </div>
        {tab === 'overview' && <Overview />}
        {tab === 'users' && <Users />}
        {tab === 'audit' && <Audit />}
        {tab === 'flags' && <Flags />}
      </div>
    </main>
  );
}

function Overview() {
  const stats = useQuery({ queryKey: ['admin-stats'], queryFn: () => api.get<StatsResponse>('/api/admin/stats') });
  if (stats.isLoading) return <Spinner label="Loading platform metrics…" />;
  if (stats.error) return <p className="text-[11px] text-rose-300">{(stats.error as Error).message}</p>;
  const data = stats.data!;
  return (
    <div className="space-y-2">
      <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
        {[
          ['Users', String(data.users.total)],
          ['New today', String(data.users.newToday?.c ?? 0)],
          ['Active subs', String(data.users.activeSubscriptions)],
          ['Paid revenue', `${data.revenue.lifetimePaidAmount} ${data.revenue.currency}`],
          ['AI today', String(data.usage.aiAnalysesToday)],
          ['Backtests today', String(data.usage.backtestsToday)],
          ['Active alerts', String(data.usage.activeAlerts)],
          ['Paper positions', String(data.usage.openPaperPositions)],
        ].map(([label, value]) => (
          <div key={label} className="q-panel p-2">
            <p className="text-[9px] uppercase tracking-wider text-slate-500">{label}</p>
            <p className="q-mono text-[14px] text-slate-100">{value}</p>
          </div>
        ))}
      </div>
      <div className="q-panel p-3 text-[11px]">
        <p className="text-slate-300">Indicators registered: <span className="q-mono">{data.platform.indicators}</span></p>
        <p className="text-slate-300">MT5 execution mode: <span className="q-mono">{data.platform.executionMode}</span> · live enabled: {data.platform.liveExecutionEnabled ? 'yes' : 'no'}</p>
        <p className="mt-1 text-[10px] text-slate-500">Plan distribution: {data.users.planDistribution.map((p) => `${p.plan} ${p.c}`).join(' · ')}</p>
      </div>
      <div className="q-panel p-3">
        <p className="mb-1 text-[10px] uppercase tracking-wider text-slate-500">Recent audit entries</p>
        {data.auditTrail.slice(0, 8).map((row) => (
          <div key={row.id} className="flex justify-between border-b border-[#1b2230] py-0.5 text-[10.5px]">
            <span className="text-slate-400">{row.action}</span>
            <span className="text-slate-600">{row.actor_email ?? 'system'} · {new Date(row.created_at).toLocaleString()}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function Users() {
  const [query, setQuery] = useState('');
  const queryClient = useQueryClient();
  const users = useQuery({
    queryKey: ['admin-users', query],
    queryFn: () => api.get<{ users: AdminUser[]; total: number }>(`/api/admin/users?limit=100${query ? `&q=${encodeURIComponent(query)}` : ''}`),
  });

  const update = async (id: string, patch: Record<string, unknown>) => {
    try {
      await api.patch(`/api/admin/users/${id}`, patch);
      toast('User updated', 'success');
      void queryClient.invalidateQueries({ queryKey: ['admin-users'] });
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Update failed', 'error');
    }
  };

  return (
    <div className="space-y-2">
      <input className="q-input max-w-xs" placeholder="Search email or name" value={query} onChange={(e) => setQuery(e.target.value)} />
      {users.isLoading && <Spinner label="Loading users…" />}
      <div className="overflow-x-auto rounded-lg border border-[#252d3a]">
        <table className="q-table">
          <thead><tr><th>Email</th><th>Role</th><th>Plan</th><th>Verified</th><th>Status</th><th>Joined</th><th>Actions</th></tr></thead>
          <tbody>
            {users.data?.users.map((user) => (
              <tr key={user.id}>
                <td className="text-slate-200">{user.email}<span className="block text-[9.5px] text-slate-600">{user.name}</span></td>
                <td><Badge tone={user.role === 'super_admin' ? 'info' : user.role === 'admin' ? 'warn' : 'neutral'}>{user.role}</Badge></td>
                <td>
                  <select
                    className="q-input px-1 py-0.5 text-[10px]"
                    value={user.plan}
                    onChange={(e) => void update(user.id, { plan: e.target.value })}
                  >
                    {['free', 'basic', 'pro', 'premium', 'admin'].map((p) => <option key={p} value={p}>{p}</option>)}
                  </select>
                </td>
                <td className={user.email_verified ? 'text-emerald-400' : 'text-amber-300'}>{user.email_verified ? 'yes' : 'no'}</td>
                <td>{user.banned ? <Badge tone="bear">banned</Badge> : <Badge tone="bull">active</Badge>}</td>
                <td className="text-slate-500">{new Date(user.created_at).toLocaleDateString()}</td>
                <td>
                  <button type="button" className="q-btn px-1.5 py-0.5 text-[9.5px]" onClick={() => void update(user.id, { banned: !user.banned, banReason: user.banned ? null : 'Policy violation' })}>
                    {user.banned ? 'Unban' : 'Ban'}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-[10px] text-slate-600">
        {users.data?.total ?? 0} users. Administrators cannot modify other administrators unless they are a super admin;
        every change is written to the audit log.
      </p>
    </div>
  );
}

function Audit() {
  const audit = useQuery({
    queryKey: ['admin-audit'],
    queryFn: () => api.get<{ entries: Array<{ id: string; action: string; actor_email: string | null; target: string | null; created_at: number; ip: string | null }> }>('/api/admin/audit'),
  });
  if (audit.isLoading) return <Spinner label="Loading audit trail…" />;
  return (
    <div className="overflow-x-auto rounded-lg border border-[#252d3a]">
      <table className="q-table">
        <thead><tr><th>Action</th><th>Actor</th><th>Target</th><th>IP</th><th>When</th></tr></thead>
        <tbody>
          {audit.data?.entries.map((entry) => (
            <tr key={entry.id}>
              <td className="text-slate-300">{entry.action}</td>
              <td className="text-slate-400">{entry.actor_email ?? 'system'}</td>
              <td className="text-slate-500">{entry.target ?? '—'}</td>
              <td className="text-slate-600">{entry.ip ?? '—'}</td>
              <td className="text-slate-500">{new Date(entry.created_at).toLocaleString()}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Flags() {
  const queryClient = useQueryClient();
  const flags = useQuery({
    queryKey: ['admin-flags'],
    queryFn: () => api.get<{ flags: Array<{ key: string; value: string; description: string | null; updated_at: number }> }>('/api/admin/flags'),
  });

  const toggle = async (key: string, value: string) => {
    try {
      await api.patch('/api/admin/flags', { key, value: value === 'true' ? 'false' : 'true' });
      void queryClient.invalidateQueries({ queryKey: ['admin-flags'] });
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Flag update failed', 'error');
    }
  };

  if (flags.isLoading) return <Spinner label="Loading feature flags…" />;
  return (
    <div className="space-y-1">
      {flags.data?.flags.map((flag) => (
        <div key={flag.key} className="flex items-center justify-between rounded border border-[#252d3a] px-2 py-1 text-[11px]">
          <div>
            <p className="text-slate-200">{flag.key}</p>
            <p className="text-[10px] text-slate-500">{flag.description ?? 'No description'}</p>
          </div>
          <div className="flex items-center gap-1">
            <Badge tone={flag.value === 'true' ? 'bull' : 'neutral'}>{flag.value}</Badge>
            <button type="button" className="q-btn px-1.5 py-0.5 text-[9.5px]" onClick={() => void toggle(flag.key, flag.value)}>Toggle</button>
          </div>
        </div>
      ))}
      <p className="text-[10px] text-slate-600">Flag changes are audited as <code className="q-mono">admin.flag_update</code>.</p>
    </div>
  );
}
