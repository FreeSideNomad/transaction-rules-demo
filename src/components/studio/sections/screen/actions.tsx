import { ArrowDown, ArrowUp, Trash2 } from 'lucide-react';
import { labelWithin } from '../../../../lib/presentation';
import type { Action } from '../../../../lib/presentation-doc';
import { moveItem, setActionKind, setActions } from '../../../../lib/presentation-edit';
import { Button } from '../../../ui/button';
import { DiagnosticText } from '../../diagnostics-context';
import { EditableTable, SectionCard, TextCell, type Column } from '../../ui';
import { useApply } from '../opening/fields';
import type { SectionProps } from '../types';

const KINDS: [Action['kind'], string][] = [['post', 'Post a transaction'], ['advance', 'Run day ends'], ['forecast', 'Run forecast'],
  ['solve', 'Solve instalments'], ['property', 'Change a property'], ['date', 'Change a date'], ['override', 'Account override']];

export function ActionsCard({ presentation, names, display, readOnly, edit }: SectionProps) {
  const apply = useApply(edit);
  const authored = presentation?.actions;
  // Until the author lists them, the actions are the engine's default; the first edit writes them out.
  const actions: Action[] = authored ?? (display?.actions ?? []).map(({ id, kind, label, placement, transaction_type, property, date, inputs }) =>
    ({ id, kind, label, placement, transaction_type, property, date, ...(Object.keys(inputs).length && { inputs }) }));
  const write = (next: Action[]) => apply(p => setActions(p, next));
  const patch = (index: number, change: Partial<Action>) => write(actions.map((item, at) => at === index ? { ...item, ...change } : item));
  const used = new Set(actions.map(action => action.id));
  let k = 1;
  while (used.has('action_' + k)) k++;
  const choose = (index: number, key: 'transaction_type' | 'property' | 'date', list: string[], labels: { name: string; label: string }[], authored?: Record<string, { label?: string }>) => {
    const current = actions[index][key];
    return <select data-tour={`screen-action:${actions[index].id}:${key === 'transaction_type' ? 'transaction-type' : key}`} aria-label={`${key === 'transaction_type' ? 'Transaction type' : key === 'property' ? 'Property' : 'Date'} of ${actions[index].id}`}
      value={current ?? ''} disabled={readOnly} onChange={event => patch(index, { [key]: event.target.value || undefined })}>
      <option value="">Choose</option>
      {(current && !list.includes(current) ? [...list, current] : list).map(name => <option key={name} value={name}>{labelWithin(labels, authored, name)}</option>)}</select>;
  };
  const columns: Column<Action>[] = [
    { key: 'label', header: 'Label', width: '22%', cell: (a, i) => <TextCell label={'Label of ' + a.id} tour={`screen-action:${a.id}:label`} value={a.label ?? ''} readOnly={readOnly}
      pointer={`/actions/${i}/label`} onCommit={label => patch(i, { label: label || undefined })} /> },
    { key: 'kind', header: 'Kind', width: '18%', cell: (a, i) => <select aria-label={'Kind of ' + a.id} data-tour={`screen-action:${a.id}:kind`} value={a.kind} disabled={readOnly}
      onChange={event => write(actions.map((item, at) => at === i ? setActionKind(item, event.target.value as Action['kind']) : item))}>
      {KINDS.map(([value, text]) => <option key={value} value={value}>{text}</option>)}</select> },
    { key: 'target', header: 'Applies to', width: '20%', cell: (a, i) => a.kind === 'post' ? choose(i, 'transaction_type', names?.externalTypes ?? [], display?.transaction_types ?? [], presentation?.transaction_types)
      : a.kind === 'property' ? choose(i, 'property', names?.properties ?? [], display?.properties ?? [], presentation?.properties)
        : a.kind === 'date' ? choose(i, 'date', names?.dates ?? [], display?.dates ?? [], presentation?.dates)
          : <span className="studio-muted">Nothing to choose</span> },
    { key: 'placement', header: 'Placement', width: '14%', cell: (a, i) => <select aria-label={'Placement of ' + a.id} value={a.placement ?? ''} disabled={readOnly}
      onChange={event => patch(i, { placement: (event.target.value || undefined) as Action['placement'] })}>
      <option value="">Default</option><option value="header">Header</option><option value="terms">Terms</option></select> },
    { key: 'order', header: 'Order', width: '16%', cell: (a, i) => readOnly ? null : <span className="studio-row-buttons">
      <Button type="button" variant="ghost" size="icon-xs" aria-label={`Move ${a.label || a.id} up`} disabled={i === 0}
        onClick={() => write(moveItem(actions, i, -1))}><ArrowUp /></Button>
      <Button type="button" variant="ghost" size="icon-xs" aria-label={`Move ${a.label || a.id} down`} disabled={i === actions.length - 1}
        onClick={() => write(moveItem(actions, i, 1))}><ArrowDown /></Button>
      <Button type="button" variant="ghost" size="icon-xs" aria-label={`Remove ${a.label || a.id}`} data-tour={`screen-action:${a.id}:remove`}
        onClick={() => write(actions.filter((_, at) => at !== i))}><Trash2 /></Button></span> },
  ];
  return <SectionCard title="Actions" tour="screen-actions" summary="The buttons on the account screen, in order."
    actions={!readOnly && authored && <Button type="button" variant="outline" size="sm" onClick={() => apply(p => setActions(p, undefined))}>Use default actions</Button>}>
    <EditableTable label="Actions" columns={columns} rows={actions} rowKey={a => a.id} rowTour={a => `screen-action:${a.id}`} readOnly={readOnly || (!authored && !display)}
      empty={display || authored ? 'No actions are shown.' : 'The default actions appear once the draft is valid.'}
      addLabel="Add action" addTour="screen-actions:add" onAdd={() => write([...actions, { id: 'action_' + k, kind: 'override', label: 'New action' }])} />
    <DiagnosticText pointer="/actions" deep />
  </SectionCard>;
}
