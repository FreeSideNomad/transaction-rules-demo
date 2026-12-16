import { createContext, useContext, useMemo, type ReactNode } from 'react';
import type { Diagnostic } from '../../account-api';
import { diagnosticsAt } from '../../lib/presentation-diagnostics';

export const DiagnosticsContext = createContext<Diagnostic[]>([]);

export function DiagnosticsProvider({ diagnostics, children }: { diagnostics: Diagnostic[]; children: ReactNode }) {
  return <DiagnosticsContext.Provider value={diagnostics}>{children}</DiagnosticsContext.Provider>;
}

export function useDiagnostics(pointer: string | undefined, deep = false) {
  const all = useContext(DiagnosticsContext);
  return useMemo(() => {
    const messages = pointer === undefined ? [] : diagnosticsAt(all, pointer, deep).map(item => item.message);
    const id = 'diagnostic-' + ((pointer ?? '').replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-|-$/g, '') || 'document');
    const props: { 'aria-invalid'?: true; 'aria-describedby'?: string } =
      messages.length ? { 'aria-invalid': true, 'aria-describedby': id } : {};
    return { id, messages, props };
  }, [all, pointer, deep]);
}

export function DiagnosticText({ pointer, deep }: { pointer: string; deep?: boolean }) {
  const { id, messages } = useDiagnostics(pointer, deep);
  return messages.length ? <small className="field-error" id={id}>{messages.join(' ')}</small> : null;
}
