import { useState } from 'react';
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';
import type { AccountTypeDisplay } from '../../account-api';
import { labelOf } from '../../lib/presentation';
import type { Action, EngineNames, Presentation } from '../../lib/presentation-doc';
import { moveItem, setActionKind, setActions } from '../../lib/presentation-edit';
import { Button } from '../ui/button';
import { DiagnosticText, useDiagnostics } from './diagnostics-context';
import { ActionInputs } from './action-inputs';

const kinds: Action['kind'][] = ['post', 'advance', 'forecast', 'solve', 'property', 'date', 'override'];

interface Props {
  document: Presentation; names: EngineNames | undefined; display: AccountTypeDisplay | undefined;
  onChange: (next: Presentation) => void; disabled: boolean;
}

function ActionBlock({ action, index, actions, names, display, document, onChange, disabled }: Props & { action: Action; index: number; actions: Action[] }) {
  const n = index + 1;
  const base = '/actions/' + index;
  const [draft, setDraft] = useState<string>();
  const [problem, setProblem] = useState(false);
  const whole = useDiagnostics(base, true);
  const dLabel = useDiagnostics(base + '/label');
  const dKind = useDiagnostics(base + '/kind');
  const dType = useDiagnostics(base + '/transaction_type');
  const dProperty = useDiagnostics(base + '/property');
  const dDate = useDiagnostics(base + '/date');
  const dPlacement = useDiagnostics(base + '/placement');
  const replace = (next: Action) => onChange(setActions(document, actions.map((item, at) => at === index ? next : item)));
  const patch = (change: Partial<Action>) => replace({ ...action, ...change });
  const commit = () => {
    const next = draft?.trim();
    if (draft !== undefined && next !== action.id) {
      if (!next || actions.some((other, at) => at !== index && other.id === next)) { setProblem(true); setDraft(undefined); return; }
      patch({ id: next });
    }
    setProblem(false);
    setDraft(undefined);
  };
  const types = names?.externalTypes ?? [];
  const labels = display?.transaction_types ?? [];
  const current = action.transaction_type;
  return <div className="layout-group">
    <div className="actions">
      <input aria-label={`Id for action ${n}`} value={draft ?? action.id} disabled={disabled}
        onChange={event => { setDraft(event.target.value); setProblem(false); }} onBlur={commit}
        onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); commit(); } }} />
      {problem && <small className="field-error" role="alert">Use a unique, non-empty id.</small>}
      <select aria-label={`Kind for action ${n}`} value={action.kind} disabled={disabled} {...dKind.props}
        onChange={event => replace(setActionKind(action, event.target.value as Action['kind']))}>
        {kinds.map(kind => <option key={kind} value={kind}>{kind}</option>)}
      </select>
      <input aria-label={`Label for action ${n}`} value={action.label ?? ''} disabled={disabled} {...dLabel.props}
        onChange={event => patch({ label: event.target.value })} />
      <select aria-label={`Placement for action ${n}`} value={action.placement ?? ''} disabled={disabled} {...dPlacement.props}
        onChange={event => patch({ placement: (event.target.value || undefined) as Action['placement'] })}>
        <option value="">Default{display?.actions.find(item => item.id === action.id) ? ` (${display.actions.find(item => item.id === action.id)?.placement})` : ''}</option><option value="header">Header</option><option value="terms">Terms</option>
      </select>
      {action.kind === 'post' && <select aria-label={`Transaction type for action ${n}`} value={current ?? ''} disabled={disabled} {...dType.props}
        onChange={event => patch({ transaction_type: event.target.value || undefined })}>
        <option value="">Choose a type</option>
        {(current && !types.includes(current) ? [...types, current] : types).map(type => <option key={type} value={type}>{labelOf(labels, type)}</option>)}
      </select>}
      {action.kind === 'property' && <select aria-label={`Property for action ${n}`} value={action.property ?? ''} disabled={disabled} {...dProperty.props}
        onChange={event => patch({ property: event.target.value || undefined })}>
        <option value="">Choose a property</option>
        {(action.property && !names?.properties.includes(action.property) ? [...(names?.properties ?? []), action.property] : names?.properties ?? [])
          .map(name => <option key={name} value={name}>{labelOf(display?.properties ?? [], name)}</option>)}
      </select>}
      {action.kind === 'date' && <select aria-label={`Date for action ${n}`} value={action.date ?? ''} disabled={disabled} {...dDate.props}
        onChange={event => patch({ date: event.target.value || undefined })}>
        <option value="">Choose a date</option>
        {(action.date && !names?.dates.includes(action.date) ? [...(names?.dates ?? []), action.date] : names?.dates ?? [])
          .map(name => <option key={name} value={name}>{labelOf(display?.dates ?? [], name)}</option>)}
      </select>}
      <Button type="button" variant="ghost" size="icon-xs" aria-label={`Move action ${n} up`} disabled={disabled || index === 0}
        onClick={() => onChange(setActions(document, moveItem(actions, index, -1)))}><ArrowUp /></Button>
      <Button type="button" variant="ghost" size="icon-xs" aria-label={`Move action ${n} down`} disabled={disabled || index === actions.length - 1}
        onClick={() => onChange(setActions(document, moveItem(actions, index, 1)))}><ArrowDown /></Button>
      <Button type="button" variant="ghost" size="icon-xs" aria-label={`Remove action ${n}`} disabled={disabled}
        onClick={() => onChange(setActions(document, actions.filter((_, at) => at !== index)))}><Trash2 /></Button>
    </div>
    <ActionInputs action={action} n={n} base={base} disabled={disabled} onChange={patch} />
    {whole.messages.length > 0 && <DiagnosticText pointer={base} deep />}
  </div>;
}

export function ActionsEditor(props: Props) {
  const { document, display, onChange, disabled } = props;
  const actions = document.actions;
  if (actions === undefined) {
    const defaults = display?.actions ?? [];
    return <div className="actions">
      <p className="hint">Default actions: {defaults.map(action => action.label).join(', ') || 'none'}.</p>
      <Button type="button" variant="outline" size="sm" disabled={disabled || !display} onClick={() => onChange(setActions(document,
        defaults.map(({ id, kind, label, placement, transaction_type, property, inputs }) =>
          ({ id, kind, label, placement, transaction_type, property, inputs }))))}>Customize actions</Button>
    </div>;
  }
  const used = new Set(actions.map(action => action.id));
  let k = 1;
  while (used.has('action_' + k)) k++;
  return <>
    {actions.length === 0 && <p className="hint">No actions are shown.</p>}
    {actions.map((action, index) => <ActionBlock key={action.id} {...props} action={action} index={index} actions={actions} />)}
    <div className="actions">
      <Button type="button" variant="outline" size="sm" disabled={disabled}
        onClick={() => onChange(setActions(document, [...actions, { id: 'action_' + k, kind: 'override', label: 'New action' }]))}><Plus /> Add action</Button>
      <Button type="button" variant="outline" size="sm" disabled={disabled}
        onClick={() => onChange(setActions(document, undefined))}>Use default actions</Button>
    </div>
  </>;
}

