import type { ReactNode } from 'react';

export function SectionCard({ title, summary, actions, empty, tour, children }:
  { title: string; summary?: ReactNode; actions?: ReactNode; empty?: ReactNode; tour?: string; children?: ReactNode }) {
  return <section className="studio-card" aria-label={title} data-tour={tour}>
    <header>
      <div><h2>{title}</h2>{summary && <p>{summary}</p>}</div>
      {actions && <div className="studio-card-actions">{actions}</div>}
    </header>
    {children ?? (empty && <div className="studio-empty">{empty}</div>)}
  </section>;
}
