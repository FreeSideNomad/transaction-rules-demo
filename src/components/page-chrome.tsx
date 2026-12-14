import type { ReactNode } from 'react';
import { CheckCircle2 } from 'lucide-react';

export function Notice({ text, error = false }: { text: string; error?: boolean }) {
  return text ? <p role={error ? 'alert' : 'status'} className={error ? 'notice error' : 'notice'}>
    {!error && <CheckCircle2 size={16} aria-hidden="true" />}{text}
  </p> : null;
}

export function Badge({ children, tone }: { children: ReactNode; tone?: 'live' | 'forecast' | 'adjustment' }) {
  return <span className="badge" data-tone={tone}>{children}</span>;
}

export function PageTitle({ title, description, children }: { title: string; description?: string; children?: ReactNode }) {
  return <div className="page-title"><div><h1>{title}</h1>{description && <p>{description}</p>}</div>
    {children && <div className="actions">{children}</div>}
  </div>;
}
