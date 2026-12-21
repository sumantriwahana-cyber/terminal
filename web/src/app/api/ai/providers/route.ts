import { route, jsonOk } from '@/lib/api/http';
import { aiProviderStatus } from '@/lib/ai/providers';

export const runtime = 'nodejs';

export const GET = route(async () => {
  return jsonOk({
    providers: aiProviderStatus(),
    default: process.env.AI_DEFAULT_PROVIDER ?? 'rules',
    note: 'API keys live only on the server. The browser never receives provider credentials.',
  });
});
