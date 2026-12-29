import type { ReactNode } from 'react';

export function PageCard({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mx-auto mt-6 grid max-w-sm gap-4 rounded-lg bg-surface p-5 shadow-card">
      <h2 className="text-xl font-extrabold tracking-tight text-ink">{title}</h2>
      {children}
    </section>
  );
}
