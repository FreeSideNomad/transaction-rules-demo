import { useRef } from 'react';
import type { ChecklistItem } from '../../lib/studio-pieces';
import './tour-checklist.css';

type Line = ChecklistItem & { kind: 'piece' | 'validity' };

function validityLine(valid: boolean | undefined): Line {
  if (valid === undefined) return { kind: 'validity', label: 'Checking the draft…', held: false };
  // "Not valid yet" never contains "Draft is valid", so a search for the valid line cannot match it.
  return valid
    ? { kind: 'validity', label: 'Draft is valid', held: true }
    : { kind: 'validity', label: 'Draft is not valid yet: see the problems in the bar', held: false };
}

/** The pieces a build step adds, each ticked once the draft holds it, a checkpoint's validity, and why. */
export function TourChecklist({ items, checkpoint, valid, why }: {
  items: ChecklistItem[]; checkpoint: boolean; valid: boolean | undefined; why: string | undefined;
}) {
  // Every autosave re-checks the draft and briefly clears `valid`. While it checks again, keep showing the
  // last answer for this step's checklist, so the count does not drop and rise on each keystroke.
  const step = items.map(item => item.label).join('\n');
  const known = useRef<{ step: string; valid: boolean }>(undefined);
  if (valid !== undefined) known.current = { step, valid };
  const shown = valid ?? (known.current?.step === step ? known.current.valid : undefined);
  const lines: Line[] = [...items.map(item => ({ ...item, kind: 'piece' as const })), ...(checkpoint ? [validityLine(shown)] : [])];
  const done = lines.filter(line => line.held).length;
  return <div className="tour-checklist">
    {lines.length > 0 && <>
      <p className="tour-checklist-count" aria-live="polite">{done} of {lines.length} done</p>
      <ul aria-label="What this step adds">{lines.map((line, index) => <li key={index} data-held={String(line.held)} data-kind={line.kind}>
        <span className="tour-checklist-mark" aria-hidden="true">{line.held ? '✓' : '○'}</span>
        <span className="tour-checklist-label">{line.label}<span className="sr-only">{line.held ? ', done' : ', to do'}</span></span>
      </li>)}</ul>
    </>}
    {why && <p className="tour-why">{why}</p>}
  </div>;
}
