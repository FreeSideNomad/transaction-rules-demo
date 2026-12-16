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
  // Closing never moves focus by itself: only Enter and Escape return it to the pencil, so a blur
  // (Tab or a click elsewhere) leaves focus where the user sent it.
  const close = (restoreFocus: boolean) => {
    setEditing(false); setProblem(undefined);
    if (restoreFocus) requestAnimationFrame(() => opener.current?.focus());
  };
  // Like TextCell, a blur commits. A rename that returns a problem keeps the old name and closes the editor
  // on blur (nothing stuck); on Enter the problem stays visible so it can be fixed.
  const commit = (viaEnter: boolean) => {
    if (draft === value) return close(viaEnter);
    const found = onRename(draft);
    if (found && viaEnter) setProblem(found); else close(viaEnter);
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
        // Inside a table the row's own Enter handling would blur the input at once and close it over a problem.
        if (event.key === 'Enter' && !event.nativeEvent.isComposing) { event.preventDefault(); event.stopPropagation(); commit(true); }
        if (event.key === 'Escape') { event.preventDefault(); close(true); }
      }}
      onBlur={() => commit(false)} />
    {problem && <small className="field-error" role="alert">{problem}</small>}
  </span>;
}
