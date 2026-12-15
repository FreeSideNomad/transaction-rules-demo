import { useId, type ReactNode } from 'react';

export function TermSection({ title, count, children }: {
  title: string; count?: number; children: ReactNode;
}) {
  const id = useId();
  return <section className="term-section" aria-labelledby={id}>
    <h3 id={id}>{title}{count !== undefined && <span className="term-count"> ({count})</span>}</h3>
    {children}
  </section>;
}

export function TermGroup({ title, count, children }: { title: string; count: number; children: ReactNode }) {
  return <div className="term-group">
    <h4>{title} <span className="term-count">({count})</span></h4>
    {children}
  </div>;
}

export const TermList = ({ children }: { children: ReactNode }) => <dl className="term-list">{children}</dl>;

export function TermRow({ name, badges, value }: {
  name: ReactNode; badges?: ReactNode; value?: ReactNode;
}) {
  return <div className="term-row">
    <dt>{name}</dt>
    {badges && <dd className="term-badges">{badges}</dd>}
    {value !== undefined && <dd className="term-value">{value}</dd>}
  </div>;
}

export const Badge = ({ children, tone }: { children: ReactNode; tone?: 'muted' | 'positive' }) =>
  <span className={'term-badge term-badge-' + (tone ?? 'muted')}>{children}</span>;
