import type { ReactNode } from 'react';

export function PageCard({
  title,
  intro,
  children,
}: {
  title: string;
  intro?: string;
  children: ReactNode;
}) {
  return (
    <section className="mx-auto mt-6 grid max-w-sm gap-4 rounded-lg bg-surface p-5 shadow-card">
      <div className="grid gap-1">
        <h2 className="text-xl font-extrabold tracking-tight text-ink">{title}</h2>
        {intro ? <p className="text-sm text-muted">{intro}</p> : null}
      </div>
      {children}
    </section>
  );
}
