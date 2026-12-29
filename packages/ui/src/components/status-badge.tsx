import type { ReactNode } from 'react';
import { cn } from '../lib/cn.js';

export type Tone = 'ok' | 'warn' | 'err' | 'info';

const toneClass: Record<Tone, string> = {
  ok: 'bg-ok-bg text-ok-ink',
  warn: 'bg-warn-bg text-warn-ink',
  err: 'bg-err-bg text-err-ink',
  info: 'bg-info-bg text-info-ink',
};

export function StatusBadge({ tone, children }: { tone: Tone; children: ReactNode }) {
  return (
    <span
      data-tone={tone}
      className={cn(
        'inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-extrabold',
        toneClass[tone],
      )}
    >
      {children}
    </span>
  );
}
