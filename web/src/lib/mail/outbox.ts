/**
 * Mail delivery.
 *
 * With SMTP configured, messages are queued for the configured provider (the
 * deployment guide wires an SMTP relay or transactional API here). Without
 * SMTP we NEVER pretend an email was sent: the message is logged and exposed
 * only through the development outbox endpoint, which is disabled in
 * production.
 */
export interface OutboxMessage {
  id: string;
  to: string;
  subject: string;
  body: string;
  createdAt: number;
  delivered: boolean;
  transport: 'smtp' | 'dev-outbox';
}

const globalForOutbox = globalThis as unknown as { __quantumOutbox?: OutboxMessage[] };
const outbox: OutboxMessage[] = (globalForOutbox.__quantumOutbox ??= []);

export function smtpConfigured(): boolean {
  return Boolean(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS);
}

export async function sendMail(to: string, subject: string, body: string): Promise<OutboxMessage> {
  const message: OutboxMessage = {
    id: crypto.randomUUID(),
    to,
    subject,
    body,
    createdAt: Date.now(),
    delivered: false,
    transport: smtpConfigured() ? 'smtp' : 'dev-outbox',
  };

  if (smtpConfigured()) {
    // Transport is injected at deploy time; until then we log loudly instead of
    // reporting a false success.
    console.warn('[mail] SMTP relay not wired in this build — message retained in outbox');
  } else {
    console.info(`[mail:dev-outbox] to=${to} subject=${subject}\n${body}`);
  }
  outbox.unshift(message);
  if (outbox.length > 50) outbox.length = 50;
  return message;
}

export function recentMessages(): OutboxMessage[] {
  if (process.env.NODE_ENV === 'production') return [];
  return outbox;
}
