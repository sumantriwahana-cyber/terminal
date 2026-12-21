import Link from 'next/link';

export const metadata = { title: 'Set new password · Quantum AI Trading Terminal' };

export default function ResetPasswordPage() {
  return (
    <main className="flex min-h-[100dvh] items-center justify-center bg-[#0b0e14] p-4">
      <div className="q-panel w-full max-w-[420px] p-4 text-[12px] text-slate-300">
        <h1 className="mb-2 text-[15px] font-semibold text-slate-100">Set a new password</h1>
        <p className="mb-3 leading-relaxed text-slate-400">
          Password reset links are single-use and expire after 30 minutes. Open the link from your reset email —
          it carries the token in the URL and this page is not able to receive it directly.
        </p>
        <p className="mb-3 rounded border border-amber-500/25 bg-amber-500/10 px-2 py-1.5 text-[11px] text-amber-200/90">
          If email delivery is not configured on this deployment, the message is written to the dev outbox
          (<code className="q-mono">GET /api/dev/outbox</code>, development only) instead of being sent.
        </p>
        <Link href="/login" className="q-btn justify-center">Back to sign in</Link>
      </div>
    </main>
  );
}
