import { useRef, useState } from 'react';
import { Pencil } from 'lucide-react';
import { Button } from '../../ui/button';

/** A name shown as text; the pencil swaps in an input. `onRename` returns a problem to keep the old name. */
export function InlineName({ label, value, onRename, readOnly, tour }:
  { label: string; value: string; onRename: (to: string) => string | undefined; readOnly?: boolean; tour?: string }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);
  const [problem, setProblem] = useState<string>();
  const opener = useRef<HTMLButtonElement>(null);
  const close = () => { setEditing(false); setProblem(undefined); requestAnimationFrame(() => opener.current?.focus()); };
  const commit = () => {
    if (draft === value) return close();
    const found = onRename(draft);
    if (found) setProblem(found); else close();
  };
  if (!editing) return <span className="studio-inline-name" data-tour={tour}>
    <span className="mono">{value}</span>
    {!readOnly && <Button ref={opener} type="button" variant="ghost" size="icon-xs" aria-label={'Rename ' + label}
      onClick={() => { setDraft(value); setEditing(true); }}><Pencil /></Button>}
  </span>;
  return <span className="studio-inline-name" data-tour={tour}>
    <input aria-label={'New name for ' + label} className="mono" value={draft} autoFocus aria-invalid={problem ? true : undefined}
      onChange={event => { setDraft(event.target.value); setProblem(undefined); }}
      onKeyDown={event => {
        if (event.key === 'Enter') { event.preventDefault(); commit(); }
        if (event.key === 'Escape') { event.preventDefault(); close(); }
      }}
      onBlur={() => { if (!problem) close(); }} />
    {problem && <small className="field-error" role="alert">{problem}</small>}
  </span>;
}
