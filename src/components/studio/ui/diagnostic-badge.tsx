import { DiagnosticText, DiagnosticsContext } from '../diagnostics-context';

export { DiagnosticsContext };

/** The engine's messages for one pointer, read from the surrounding DiagnosticsContext. */
export function DiagnosticBadge({ pointer, deep }: { pointer: string; deep?: boolean }) {
  return <DiagnosticText pointer={pointer} deep={deep} />;
}
