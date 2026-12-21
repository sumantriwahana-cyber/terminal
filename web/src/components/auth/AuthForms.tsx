'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/components/providers';
import { getSymbol } from '@/lib/market/catalog';

export function LoginForm() {
  const { login } = useAuth();
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  return (
    <form
      className="space-y-2.5"
      onSubmit={async (event) => {
        event.preventDefault();
        setBusy(true);
        setError(null);
        try {
          await login(email, password);
          router.push('/terminal');
        } catch (err) {
          setError(err instanceof Error ? err.message : 'Login failed');
        } finally {
          setBusy(false);
        }
      }}
    >
      <label className="block">
        <span className="mb-1 block text-[10px] uppercase tracking-wider text-slate-500">Email</span>
        <input className="q-input" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
      </label>
      <label className="block">
        <span className="mb-1 block text-[10px] uppercase tracking-wider text-slate-500">Password</span>
        <input className="q-input" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
      </label>
      {error && <p className="rounded border border-rose-500/30 bg-rose-500/10 px-2 py-1 text-[11px] text-rose-300">{error}</p>}
      <button type="submit" className="q-btn q-btn-primary w-full justify-center" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
      <div className="flex items-center justify-between text-[11px] text-slate-500">
        <Link href="/forgot-password" className="hover:text-cyan-300">Forgot password?</Link>
        <Link href="/register" className="hover:text-cyan-300">Create account</Link>
      </div>
      <p className="text-[10px] leading-relaxed text-slate-600">
        Sessions use an httpOnly access token plus a rotating refresh token and a double-submit CSRF cookie.
      </p>
    </form>
  );
}

export function RegisterForm() {
  const { register } = useAuth();
  const [email, setEmail] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  return (
    <form
      className="space-y-2.5"
      onSubmit={async (event) => {
        event.preventDefault();
        setBusy(true);
        setError(null);
        setNotice(null);
        try {
          const result = await register(email, password, displayName);
          setNotice(
            result.warnings.length
              ? `Account created. ${result.warnings.join(' ')}`
              : 'Account created. Check your inbox for the verification link.',
          );
        } catch (err) {
          setError(err instanceof Error ? err.message : 'Registration failed');
        } finally {
          setBusy(false);
        }
      }}
    >
      <label className="block">
        <span className="mb-1 block text-[10px] uppercase tracking-wider text-slate-500">Display name</span>
        <input className="q-input" required minLength={2} value={displayName} onChange={(e) => setDisplayName(e.target.value)} />
      </label>
      <label className="block">
        <span className="mb-1 block text-[10px] uppercase tracking-wider text-slate-500">Email</span>
        <input className="q-input" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
      </label>
      <label className="block">
        <span className="mb-1 block text-[10px] uppercase tracking-wider text-slate-500">Password (min 10 chars)</span>
        <input className="q-input" type="password" autoComplete="new-password" required minLength={10} value={password} onChange={(e) => setPassword(e.target.value)} />
      </label>
      {error && <p className="rounded border border-rose-500/30 bg-rose-500/10 px-2 py-1 text-[11px] text-rose-300">{error}</p>}
      {notice && (
        <div className="space-y-1.5 rounded border border-cyan-500/30 bg-cyan-500/10 px-2 py-1 text-[11px] text-cyan-200">
          <p>{notice}</p>
          <Link href="/terminal" className="underline">Continue to the terminal →</Link>
        </div>
      )}
      <button type="submit" className="q-btn q-btn-primary w-full justify-center" disabled={busy}>{busy ? 'Creating…' : 'Create account'}</button>
      <p className="text-[10px] leading-relaxed text-slate-600">
        New accounts start on the FREE plan. No payment is taken at signup; paid plans are activated only after a verified provider webhook.
      </p>
    </form>
  );
}

export function ForgotPasswordForm() {
  const [email, setEmail] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  return (
    <form
      className="space-y-2.5"
      onSubmit={async (event) => {
        event.preventDefault();
        setBusy(true);
        try {
          const res = await fetch('/api/auth/forgot-password', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ email }),
          });
          const json = await res.json().catch(() => null);
          setMessage(json?.data?.message ?? 'If an account exists, a reset link has been issued.');
        } finally {
          setBusy(false);
        }
      }}
    >
      <label className="block">
        <span className="mb-1 block text-[10px] uppercase tracking-wider text-slate-500">Email</span>
        <input className="q-input" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
      </label>
      <button type="submit" className="q-btn q-btn-primary w-full justify-center" disabled={busy}>{busy ? 'Sending…' : 'Send reset link'}</button>
      {message && <p className="rounded border border-cyan-500/30 bg-cyan-500/10 px-2 py-1 text-[11px] text-cyan-200">{message}</p>}
    </form>
  );
}

export function AuthShell({ title, subtitle, children }: { title: string; subtitle: string; children: React.ReactNode }) {
  const meta = getSymbol('XAUUSD');
  return (
    <main className="flex min-h-[100dvh] items-center justify-center bg-[#0b0e14] px-4 py-8">
      <div className="w-full max-w-[380px]">
        <div className="mb-6 text-center">
          <p className="text-[10px] uppercase tracking-[0.3em] text-cyan-400/80">Quantum</p>
          <h1 className="text-lg font-semibold text-slate-100">AI Trading Terminal</h1>
          <p className="mt-1 text-[10.5px] text-slate-500">{meta?.description}</p>
        </div>
        <div className="q-panel p-4">
          <h2 className="text-[13px] font-semibold text-slate-200">{title}</h2>
          <p className="mb-3 text-[10.5px] text-slate-500">{subtitle}</p>
          {children}
        </div>
        <p className="mt-4 text-center text-[10px] text-slate-600">
          Analysis only — not investment advice. Live trading is disabled by default.
        </p>
      </div>
    </main>
  );
}
