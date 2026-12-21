'use client';

import dynamic from 'next/dynamic';

const TerminalShell = dynamic(() => import('@/components/terminal/TerminalShell').then((m) => m.TerminalShell), {
  ssr: false,
  loading: () => (
    <div className="flex h-[100dvh] items-center justify-center bg-[#0b0e14]">
      <p className="text-[11px] uppercase tracking-[0.3em] text-cyan-400/70">Loading terminal…</p>
    </div>
  ),
});

export default function TerminalPage() {
  return <TerminalShell />;
}
