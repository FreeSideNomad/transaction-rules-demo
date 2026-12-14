import type { Diagnostic } from '../account-api';
import type { Presentation } from './presentation-doc';

const isPresentation = (d: Diagnostic) => d.path === '/presentation' || d.path.startsWith('/presentation/');

const isConfiguration = (d: Diagnostic) => d.path === '/configuration' || d.path.startsWith('/configuration/');

/** The diagnostics that are not about the presentation document. */
export const otherDiagnostics = (diagnostics: Diagnostic[]) => diagnostics.filter(d => !isPresentation(d));

export function presentationDiagnostics(diagnostics: Diagnostic[]): Diagnostic[] {
  return diagnostics
    .filter(isPresentation)
    .map(d => ({ ...d, path: d.path.slice('/presentation'.length) }));
}

const decode = (s: string) => s.replace(/~1/g, '/').replace(/~0/g, '~');
const LABEL_KINDS: Record<string, string> = {
  positions: 'position', properties: 'property', dates: 'date', transaction_types: 'transaction type',
};

export function locate(pointer: string, document: Presentation | undefined): string {
  if (pointer === '') return 'Presentation document';
  const seg = pointer.split('/').slice(1).map(decode);
  const [head, ...rest] = seg;
  const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
  if (head === 'opening') {
    const out = ['Opening'];
    let i = 1;
    const [kind, key] = [seg[1], seg[2]];
    if (kind === 'fields' && key !== undefined) {
      const f = document?.opening?.fields?.[Number(key)];
      out.push(`field ${f?.label || f?.id || key}`);
      i = 3;
    } else if (kind === 'layout' && key !== undefined) {
      const g = document?.opening?.layout?.[Number(key)];
      out.push(g?.title ? `section ${g.title}` : `section ${Number(key) + 1}`);
      i = 3;
    } else if ((kind === 'dates' || kind === 'properties') && key !== undefined) {
      out.push(`${kind === 'dates' ? 'date' : 'property'} ${key}`);
      i = 3;
    }
    return [...out, ...seg.slice(i)].join(' › ');
  }
  if (head === 'actions' && rest[0] !== undefined) {
    const a = document?.actions?.[Number(rest[0])];
    return ['Actions', a?.label || a?.id || rest[0], ...rest.slice(1)].join(' › ');
  }
  if (head && LABEL_KINDS[head] && rest[0] !== undefined) {
    return ['Labels', `${LABEL_KINDS[head]} ${rest[0]}`, ...rest.slice(1)].join(' › ');
  }
  return [cap(head), ...rest].join(' › ');
}

export function diagnosticsAt(diagnostics: Diagnostic[], pointer: string, deep = false): Diagnostic[] {
  return diagnostics.filter(d => d.path === pointer || (deep && d.path.startsWith(pointer + '/')));
}

/** Splits diagnostics into the presentation's (paths relative to the document) and the rest. */
export function splitDiagnostics(code: string | undefined, diagnostics: Diagnostic[]): { presentation: Diagnostic[]; configuration: Diagnostic[]; other: Diagnostic[] } {
  if (code === 'presentation_invalid') {
    const presentation = diagnostics.map(d => d.path === '/presentation' ? { ...d, path: '' }
      : d.path.startsWith('/presentation/') ? { ...d, path: d.path.slice('/presentation'.length) } : d);
    return { presentation, configuration: [], other: [] };
  }
  const rest = otherDiagnostics(diagnostics);
  const configuration = rest.filter(isConfiguration);
  return { presentation: presentationDiagnostics(diagnostics), configuration, other: rest.filter(d => !isConfiguration(d)) };
}
