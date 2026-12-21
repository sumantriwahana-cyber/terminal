'use client';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { api, setCsrfToken, type ApiEnvelope } from '@/lib/client/api';

export interface SessionSnapshot {
  authenticated: boolean;
  user: {
    id: string;
    email: string;
    name: string;
    role: string;
    plan: string;
    emailVerified: boolean;
    trialEndsAt: number | null;
  } | null;
  plan?: { id: string; name: string; features: string[] };
  limits?: Record<string, number>;
  featureFlags?: Record<string, string>;
  announcement?: { title: string; body: string; level: string } | null;
}

interface AuthState {
  session: SessionSnapshot | null;
  loading: boolean;
  refresh: () => Promise<void>;
  login: (email: string, password: string) => Promise<SessionSnapshot>;
  register: (email: string, password: string, name: string) => Promise<SessionSnapshot & { warnings: string[] }>;
  logout: () => Promise<void>;
  csrfToken: string | null;
}

const AuthContext = createContext<AuthState | null>(null);

function readCookie(name: string): string | null {
  if (typeof document === 'undefined') return null;
  const match = document.cookie.match(new RegExp(`(?:^|; )${name}=([^;]*)`));
  return match ? decodeURIComponent(match[1]) : null;
}

export function Providers({ children }: { children: React.ReactNode }) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: { retry: 1, refetchOnWindowFocus: false, staleTime: 5_000 },
        },
      }),
  );
  const [session, setSession] = useState<SessionSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [csrfToken, setCsrf] = useState<string | null>(null);

  const syncCsrf = useCallback(() => {
    const token = readCookie('qat_csrf');
    if (token) {
      setCsrf(token);
      setCsrfToken(token);
    }
    return token;
  }, []);

  const refresh = useCallback(async () => {
    try {
      const res = await api.get<SessionSnapshot>('/api/auth/me');
      setSession(res);
    } catch {
      setSession({ authenticated: false, user: null });
    } finally {
      syncCsrf();
      setLoading(false);
    }
  }, [syncCsrf]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const login = useCallback(async (email: string, password: string) => {
    const res = await api.post<{ user: SessionSnapshot['user']; csrfToken: string }>('/api/auth/login', { email, password });
    setCsrf(res.csrfToken);
    setCsrfToken(res.csrfToken);
    const next = await api.get<SessionSnapshot>('/api/auth/me');
    setSession(next);
    return next;
  }, []);

  const register = useCallback(async (email: string, password: string, name: string) => {
    const res = await api.post<{
      user?: SessionSnapshot['user'];
      registered?: boolean;
      message?: string;
      warnings?: string[];
      csrfToken?: string;
    }>('/api/auth/register', { email, password, name });
    if (!res.user) throw new Error(res.message ?? 'Registration could not be completed');
    if (res.csrfToken) {
      setCsrf(res.csrfToken);
      setCsrfToken(res.csrfToken);
    }
    const next = await api.get<SessionSnapshot>('/api/auth/me');
    setSession(next);
    return { ...next, warnings: res.warnings ?? [] };
  }, []);

  const logout = useCallback(async () => {
    await api.post('/api/auth/logout', {});
    setSession({ authenticated: false, user: null });
  }, []);

  const value = useMemo<AuthState>(
    () => ({ session, loading, refresh, login, register, logout, csrfToken }),
    [session, loading, refresh, login, register, logout, csrfToken],
  );

  return (
    <QueryClientProvider client={queryClient}>
      <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
    </QueryClientProvider>
  );
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside Providers');
  return ctx;
}

export type { ApiEnvelope };
