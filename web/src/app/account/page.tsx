'use client';

import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { api } from '@/lib/client/api';
import { useAuth } from '@/components/providers';
import { Badge, EmptyState, Spinner, toast } from '@/components/ui/primitives';

interface SessionRow {
  id: string;
  created_at: number;
  last_used_at: number;
  user_agent: string | null;
  ip: string | null;
  revoked_at: number | null;
  current?: boolean;
}

export default function AccountPage() {
  const { session, loading, refresh, logout } = useAuth();
  const [name, setName] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (session?.user) setName(session.user.name);
  }, [session?.user]);

  const sessions = useQuery({
    queryKey: ['sessions'],
    queryFn: () => api.get<{ sessions: SessionRow[]; currentSessionId: string }>('/api/auth/sessions'),
    enabled: Boolean(session?.authenticated),
  });

  if (loading) return <main className="flex min-h-[100dvh] items-center justify-center bg-[#0b0e14]"><Spinner label="Loading account…" /></main>;
  if (!session?.authenticated) {
    return (
      <main className="flex min-h-[100dvh] items-center justify-center bg-[#0b0e14] p-4">
        <div className="q-panel max-w-sm p-4">
          <EmptyState title="Not signed in" hint="Sign in to manage your profile, plan and sessions." action={<Link href="/login" className="q-btn q-btn-primary mt-2">Sign in</Link>} />
        </div>
      </main>
    );
  }

  const saveProfile = async () => {
    setBusy(true);
    try {
      await api.patch('/api/auth/profile', { name });
      await refresh();
      toast('Profile updated', 'success');
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Update failed', 'error');
    } finally {
      setBusy(false);
    }
  };

  const changePassword = async () => {
    setBusy(true);
    try {
      await api.post('/api/auth/change-password', { currentPassword, newPassword });
      toast('Password changed — other sessions were revoked, please sign in again', 'success');
      setCurrentPassword('');
      setNewPassword('');
      window.location.href = '/login';
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Password change failed', 'error');
    } finally {
      setBusy(false);
    }
  };

  const revokeAll = async () => {
    try {
      await api.delete('/api/auth/sessions');
      toast('Other sessions revoked', 'success');
      await sessions.refetch();
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Revoke failed', 'error');
    }
  };

  const deleteAccount = async () => {
    if (!window.confirm('Delete this account and all stored data? This cannot be undone.')) return;
    try {
      await api.delete('/api/auth/account');
      toast('Account deleted', 'success');
      window.location.href = '/';
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Delete failed', 'error');
    }
  };

  return (
    <main className="min-h-[100dvh] bg-[#0b0e14] px-4 py-6 text-slate-300">
      <div className="mx-auto max-w-3xl space-y-3">
        <div className="flex items-center justify-between">
          <h1 className="text-lg font-semibold text-slate-100">Account</h1>
          <div className="flex gap-1">
            <Link href="/terminal" className="q-btn">Terminal</Link>
            <Link href="/pricing" className="q-btn">Plans</Link>
          </div>
        </div>

        <section className="q-panel space-y-2 p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-[12px] text-slate-200">{session.user?.email}</p>
              <p className="text-[10.5px] text-slate-500">Role {session.user?.role} · joined via email</p>
            </div>
            <div className="flex items-center gap-1">
              <Badge tone={session.user?.emailVerified ? 'bull' : 'warn'}>{session.user?.emailVerified ? 'email verified' : 'email unverified'}</Badge>
              <Badge tone="info">{session.plan?.name ?? session.user?.plan}</Badge>
            </div>
          </div>
          <div className="grid gap-1.5 sm:grid-cols-[1fr_auto]">
            <input className="q-input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Display name" />
            <button type="button" className="q-btn" onClick={() => void saveProfile()} disabled={busy}>Save name</button>
          </div>
          {session.limits && (
            <p className="text-[10px] text-slate-500">
              Limits: {session.limits.maxIndicatorsPerChart} indicators/chart · {session.limits.aiRequestsPerDay} AI/day ·{' '}
              {session.limits.backtestsPerDay} backtests/day · {session.limits.maxActiveAlerts} alerts
            </p>
          )}
        </section>

        <section className="q-panel space-y-2 p-3">
          <h2 className="text-[12px] font-semibold text-slate-200">Change password</h2>
          <p className="text-[10.5px] text-slate-500">Changing your password revokes every session, including this one.</p>
          <div className="grid gap-1.5 sm:grid-cols-2">
            <input className="q-input" type="password" placeholder="Current password" value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} />
            <input className="q-input" type="password" placeholder="New password (min 10)" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} />
          </div>
          <button type="button" className="q-btn" onClick={() => void changePassword()} disabled={busy || newPassword.length < 10 || !currentPassword}>Update password</button>
        </section>

        <section className="q-panel p-3">
          <div className="mb-2 flex items-center justify-between">
            <h2 className="text-[12px] font-semibold text-slate-200">Active sessions</h2>
            <button type="button" className="q-btn" onClick={() => void revokeAll()}>Revoke others</button>
          </div>
          {sessions.isLoading && <Spinner />}
          <div className="space-y-1">
            {sessions.data?.sessions.map((row) => (
              <div key={row.id} className="flex items-center justify-between rounded border border-[#252d3a]/60 px-2 py-1 text-[10.5px]">
                <div className="min-w-0">
                  <p className="truncate text-slate-300">{row.user_agent ?? 'unknown device'}</p>
                  <p className="text-slate-600">{row.ip ?? 'ip hidden'} · created {new Date(row.created_at).toLocaleString()}</p>
                </div>
                <Badge tone={row.revoked_at ? 'neutral' : row.id === sessions.data?.currentSessionId ? 'info' : 'bull'}>
                  {row.revoked_at ? 'revoked' : row.id === sessions.data?.currentSessionId ? 'this device' : 'active'}
                </Badge>
              </div>
            ))}
            {!sessions.isLoading && !sessions.data?.sessions.length && <p className="text-[11px] text-slate-500">No sessions listed.</p>}
          </div>
        </section>

        <section className="q-panel space-y-2 p-3">
          <h2 className="text-[12px] font-semibold text-slate-200">Danger zone</h2>
          <div className="flex flex-wrap gap-1">
            <button type="button" className="q-btn" onClick={() => void logout().then(() => { window.location.href = '/'; })}>Sign out</button>
            <button type="button" className="q-btn border-rose-500/40 text-rose-300" onClick={() => void deleteAccount()}>Delete account &amp; data</button>
          </div>
          <p className="text-[10px] text-slate-600">Deletion purges the user row and cascades to watchlists, alerts, layouts, drawings, paper trades and journal entries.</p>
        </section>
      </div>
    </main>
  );
}
