'use client';

import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { api } from '@/lib/client/api';
import { useAuth } from '@/components/providers';
import { Badge, Spinner, toast } from '@/components/ui/primitives';

interface PlanFeatureRow {
  feature: string;
  availability: Record<string, boolean>;
}

interface PlansResponse {
  plans: Array<{
    id: string;
    name: string;
    tagline: string;
    priceMonthlyUsd: number;
    trialDays: number;
    features: string[];
    limits: {
      maxIndicatorsPerChart: number;
      maxCharts: number;
      maxWatchlistSymbols: number;
      aiRequestsPerDay: number;
      backtestsPerDay: number;
      maxActiveAlerts: number;
      scannerSymbols: number;
    };
  }>;
  comparison: PlanFeatureRow[];
  paymentProviders: Record<string, boolean>;
  note: string;
}

export default function PricingPage() {
  const { session } = useAuth();
  const plans = useQuery({ queryKey: ['plans'], queryFn: () => api.get<PlansResponse>('/api/billing/plans') });

  const upgrade = async (planId: string) => {
    if (!session?.authenticated) {
      window.location.href = '/login';
      return;
    }
    try {
      const res = await api.post<{ status: string; message: string; requiredEnv?: string[] }>('/api/billing/checkout', { plan: planId });
      if (res.status === 'not_available') toast(res.message, 'error');
      else toast(res.message ?? 'Checkout session created', 'success');
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Checkout failed', 'error');
    }
  };

  return (
    <main className="min-h-[100dvh] bg-[#0b0e14] px-5 py-8 text-slate-300">
      <div className="mx-auto max-w-6xl">
        <div className="mb-5 flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-[10px] uppercase tracking-[0.3em] text-cyan-400/80">Membership</p>
            <h1 className="text-xl font-semibold text-slate-100">Plans and server-enforced entitlements</h1>
            <p className="mt-1 max-w-2xl text-[11px] leading-relaxed text-slate-500">
              Every limit below is enforced by the API. A plan change requires an admin action or a payment
              provider webhook with a verified signature — the checkout button will not fake a success.
            </p>
          </div>
          <Link href="/terminal" className="q-btn">Back to terminal</Link>
        </div>

        {plans.isLoading && <Spinner label="Loading plans…" />}
        {plans.data && (
          <>
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
              {plans.data.plans.map((plan) => {
                const current = session?.user?.plan === plan.id;
                return (
                  <div key={plan.id} className={`q-panel flex flex-col p-3 ${current ? 'border-cyan-500/50' : ''}`}>
                    <div className="flex items-center justify-between">
                      <h2 className="text-[13px] font-semibold text-slate-100">{plan.name}</h2>
                      {current && <Badge tone="bull">current</Badge>}
                    </div>
                    <p className="mt-1 text-[20px] font-semibold text-slate-100">
                      ${plan.priceMonthlyUsd}
                      <span className="text-[10px] font-normal text-slate-500"> / month</span>
                    </p>
                    {plan.trialDays > 0 && <p className="text-[10px] text-slate-500">{plan.trialDays}-day trial tier</p>}
                    <p className="mt-1 text-[10.5px] leading-snug text-slate-500">{plan.tagline}</p>
                    <ul className="mt-2 flex-1 space-y-0.5 text-[10px] text-slate-400">
                      <li>{plan.limits.maxIndicatorsPerChart} indicators / chart</li>
                      <li>{plan.limits.maxCharts} chart{plan.limits.maxCharts === 1 ? '' : 's'} in workspace</li>
                      <li>{plan.limits.aiRequestsPerDay} AI requests / day</li>
                      <li>{plan.limits.backtestsPerDay} backtests / day</li>
                      <li>{plan.limits.maxActiveAlerts} active alerts</li>
                      <li>{plan.limits.scannerSymbols} scanner symbols</li>
                    </ul>
                    <button
                      type="button"
                      className="q-btn mt-3 justify-center"
                      disabled={current || plan.id === 'free'}
                      onClick={() => void upgrade(plan.id)}
                    >
                      {current ? 'Current plan' : plan.id === 'free' ? 'Included' : `Choose ${plan.name}`}
                    </button>
                  </div>
                );
              })}
            </div>

            <div className="mt-5 overflow-x-auto rounded-lg border border-[#252d3a]">
              <table className="q-table">
                <thead>
                  <tr>
                    <th>Capability</th>
                    {plans.data.plans.map((p) => <th key={p.id}>{p.name}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {plans.data.comparison.map((row) => (
                    <tr key={row.feature}>
                      <td className="text-slate-300">{row.feature}</td>
                      {plans.data.plans.map((p) => (
                        <td key={p.id} className={row.availability[p.id] ? 'text-emerald-400' : 'text-slate-600'}>
                          {row.availability[p.id] ? 'yes' : '—'}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="mt-3 rounded-lg border border-[#252d3a] p-3 text-[10.5px] leading-relaxed text-slate-500">
              <p>{plans.data.note}</p>
              <p className="mt-1">
                Provider credentials present:{' '}
                {Object.entries(plans.data.paymentProviders).map(([k, v]) => `${k}=${v ? 'yes' : 'no'}`).join(' · ')}
              </p>
              <p className="mt-1 text-amber-300/80">
                Checkout session creation is not implemented in this build. Plans are activated by verified
                webhooks (<code className="q-mono">POST /api/billing/webhook?provider=…</code>) or by an administrator.
              </p>
            </div>
          </>
        )}
      </div>
    </main>
  );
}
