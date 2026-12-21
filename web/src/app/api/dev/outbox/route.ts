import { route, jsonOk, notFound } from '@/lib/api/http';
import { recentMessages } from '@/lib/mail/outbox';

export const runtime = 'nodejs';

/** Development-only inspection of captured emails. Disabled in production. */
export const GET = route(async () => {
  if (process.env.NODE_ENV === 'production') throw notFound();
  return jsonOk({ messages: recentMessages(), note: 'Development outbox — no email was actually delivered.' });
});
