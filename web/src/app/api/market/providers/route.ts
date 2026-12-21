import { route, jsonOk } from '@/lib/api/http';
import { getProviderStatus, providerChain } from '@/lib/market/service';
import { probeMt5Gateway } from '@/lib/market/providers/mt5gateway';

export const runtime = 'nodejs';

export const GET = route(async () => {
  const gateway = await probeMt5Gateway();
  return jsonOk({
    chain: providerChain(),
    providers: getProviderStatus(),
    mt5Gateway: gateway,
    policy: {
      liveExecutionDefault: process.env.MT5_ALLOW_LIVE_EXECUTION === 'true' ? 'enabled-by-env' : 'disabled',
      executionMode: process.env.MT5_EXECUTION_MODE ?? 'analysis_only',
      note: 'A browser cannot talk to the MT5 terminal directly. All MT5 access is proxied by the server through the Python gateway with a bearer token.',
    },
  });
});
