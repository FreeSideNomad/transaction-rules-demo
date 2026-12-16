import type { ReactNode } from 'react';

export function StickyActionBar({ children, status }: { children: ReactNode; status: ReactNode }) {
  return <div className="studio-bar" role="region" aria-label="Draft actions">
    <div className="studio-bar-status" aria-live="polite">{status}</div>
    <div className="studio-bar-actions">{children}</div>
  </div>;
}
