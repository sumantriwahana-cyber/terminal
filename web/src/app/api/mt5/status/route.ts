import { route, jsonOk } from '@/lib/api/http';
import { requireAuth } from '@/lib/auth/guard';
import { probeMt5Gateway } from '@/lib/market/providers/mt5gateway';

export const runtime = 'nodejs';

/**
 * MT5 gateway status. Only a health probe is exposed here; order routing is a
 * separate, explicitly authorised flow (and disabled by default).
 */
export const GET = route(async () => {
  await requireAuth();
  const health = await probeMt5Gateway();
  const mode = process.env.MT5_EXECUTION_MODE ?? 'analysis_only';
  const liveEnabled = process.env.MT5_ALLOW_LIVE_EXECUTION === 'true';
  return jsonOk({
    gateway: health,
    configured: Boolean(process.env.MT5_GATEWAY_URL && process.env.MT5_GATEWAY_TOKEN),
    execution: {
      mode,
      liveEnabled,
      analysisOnly: mode === 'analysis_only',
      note: 'Live routing requires both MT5_ALLOW_LIVE_EXECUTION=true and explicit user confirmation on every order. Default is analysis-only.',
    },
    implemented: {
      marketData: true,
      accountInfo: false,
      orderExecution: false,
      positionClose: false,
      history: false,
    },
    limitations: [
      'The browser cannot connect to a MetaTrader terminal directly — it has no IPC access.',
      'Order execution endpoints against the gateway are not wired in this build; the gateway itself supports them.',
      'Per-user MT5 credentials are stored encrypted in mt5_accounts but account-linking UI is not implemented yet.',
    ],
  });
});
