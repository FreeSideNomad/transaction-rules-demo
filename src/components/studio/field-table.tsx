import { useState } from 'react';
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';
import { addField, moveField, newFieldId, removeField, updateField } from '../../lib/presentation-edit';
import type { Field, Presentation } from '../../lib/presentation-doc';
import { Button } from '../ui/button';
import { DiagnosticText, useDiagnostics } from './diagnostics-context';

const types: Field['type'][] = ['decimal', 'integer', 'date', 'choice'];
const units: NonNullable<Field['unit']>[] = ['currency', 'rate', 'percent', 'number', 'years', 'months', 'days'];
const columns = 11;

function FieldRow({ field, index, count, document, onChange, disabled }: {
  field: Field; index: number; count: number; document: Presentation; onChange: (next: Presentation) => void; disabled: boolean;
}) {
  const base = '/opening/fields/' + index;
  const [draft, setDraft] = useState<string>();
  const whole = useDiagnostics(base, true);
  const dId = useDiagnostics(base + '/id');
  const dLabel = useDiagnostics(base + '/label');
  const dType = useDiagnostics(base + '/type');
  const dUnit = useDiagnostics(base + '/unit');
  const dDefault = useDiagnostics(base + '/default');
  const dFixed = useDiagnostics(base + '/fixed');
  const dMin = useDiagnostics(base + '/min');
  const dMax = useDiagnostics(base + '/max');
  const dHelp = useDiagnostics(base + '/help');
  const id = field.id;
  const patch = (change: Partial<Field>) => onChange(updateField(document, index, change));
  const text = (key: 'label' | 'default' | 'fixed' | 'min' | 'max' | 'help', name: string, props: object) => (
    <input aria-label={`${name} for field ${id}`} value={field[key] ?? ''} disabled={disabled} {...props}
      onChange={event => patch({ [key]: event.target.value })} />);
  const [idProblem, setIdProblem] = useState(false);
  const commitId = () => {
    const next = draft?.trim();
    if (draft !== undefined && next !== id) {
      const taken = (document.opening?.fields ?? []).some((other, at) => at !== index && other.id === next);
      if (!next || taken) { setIdProblem(true); setDraft(undefined); return; }
      patch({ id: next });
    }
    setIdProblem(false);
    setDraft(undefined);
  };
  const options = field.options ?? [];
  const setOptions = (next: NonNullable<Field['options']>) => patch({ options: next });

  return <tbody>
    <tr>
      <td><input aria-label={`Id for field ${id}`} value={draft ?? id} disabled={disabled} {...dId.props}
        onChange={event => { setDraft(event.target.value); setIdProblem(false); }} onBlur={commitId}
        onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); commitId(); } }} />
        {idProblem && <small className="field-error" role="alert">Use a unique, non-empty id.</small>}</td>
      <td>{text('label', 'Label', dLabel.props)}</td>
      <td><select aria-label={`Type for field ${id}`} value={field.type} disabled={disabled} {...dType.props}
        onChange={event => {
          const type = event.target.value as Field['type'];
          patch(type === 'choice' ? { type } : { type, options: undefined });
        }}>
        {types.map(type => <option key={type} value={type}>{type}</option>)}
      </select></td>
      <td><select aria-label={`Unit for field ${id}`} value={field.unit ?? ''} disabled={disabled} {...dUnit.props}
        onChange={event => patch({ unit: (event.target.value || undefined) as Field['unit'] })}>
        <option value="">none</option>
        {units.map(unit => <option key={unit} value={unit}>{unit}</option>)}
      </select></td>
      <td><input type="checkbox" aria-label={`Required for field ${id}`} checked={field.required === true} disabled={disabled}
        onChange={event => patch({ required: event.target.checked || undefined })} /></td>
      <td>{text('default', 'Default', dDefault.props)}</td>
      <td>{text('fixed', 'Fixed', dFixed.props)}</td>
      <td>{text('min', 'Min', dMin.props)}</td>
      <td>{text('max', 'Max', dMax.props)}</td>
      <td>{text('help', 'Help', dHelp.props)}</td>
      <td className="row-actions">
        <Button type="button" variant="ghost" size="icon-xs" aria-label={`Move field ${id} up`} disabled={disabled || index === 0}
          onClick={() => onChange(moveField(document, index, -1))}><ArrowUp /></Button>
        <Button type="button" variant="ghost" size="icon-xs" aria-label={`Move field ${id} down`} disabled={disabled || index === count - 1}
          onClick={() => onChange(moveField(document, index, 1))}><ArrowDown /></Button>
        <Button type="button" variant="ghost" size="icon-xs" aria-label={`Remove field ${id}`} disabled={disabled}
          onClick={() => onChange(removeField(document, index))}><Trash2 /></Button>
      </td>
    </tr>
    {field.type === 'choice' && <tr><td colSpan={columns}><div className="option-rows">
      {options.map((option, at) => <div key={at} className="option-row">
        <input aria-label={`Option value ${at + 1} for field ${id}`} value={option.value ?? ''} disabled={disabled}
          onChange={event => setOptions(options.map((item, i) => i === at ? { ...item, value: event.target.value } : item))} />
        <input aria-label={`Option label ${at + 1} for field ${id}`} value={option.label ?? ''} disabled={disabled}
          onChange={event => setOptions(options.map((item, i) => i === at ? { ...item, label: event.target.value } : item))} />
        <Button type="button" variant="ghost" size="icon-xs" aria-label={`Remove option ${at + 1} for field ${id}`} disabled={disabled}
          onClick={() => setOptions(options.filter((_, i) => i !== at))}><Trash2 /></Button>
      </div>)}
      <Button type="button" variant="outline" size="xs" aria-label={`Add option for field ${id}`} disabled={disabled}
        onClick={() => setOptions([...options, { value: '', label: '' }])}><Plus /> Option</Button>
    </div></td></tr>}
    {whole.messages.length > 0 && <tr><td colSpan={columns}><DiagnosticText pointer={base} deep /></td></tr>}
  </tbody>;
}

export function FieldTable({ document, onChange, disabled }: { document: Presentation; onChange: (next: Presentation) => void; disabled: boolean }) {
  const fields = document.opening?.fields ?? [];
  // Keyed by id (and repeat number) so row state follows a field when others move.
  const seen = new Map<string, number>();
  const rowKeys = fields.map(field => { const n = (seen.get(field.id) ?? 0) + 1; seen.set(field.id, n); return `${field.id}#${n}`; });
  return <>
    <div className="table-scroll"><table aria-label="Fields" className="compact-table">
      <thead><tr>{['Id', 'Label', 'Type', 'Unit', 'Required', 'Default', 'Fixed', 'Min', 'Max', 'Help', 'Actions'].map((title, at) =>
        <th key={at}>{title === 'Actions' ? <span className="sr-only">Actions</span> : title}</th>)}</tr></thead>
      {fields.map((field, index) => <FieldRow key={rowKeys[index]} field={field} index={index} count={fields.length} document={document}
        onChange={onChange} disabled={disabled} />)}
    </table></div>
    <div className="actions">
      <Button type="button" variant="outline" size="sm" disabled={disabled}
        onClick={() => onChange(addField(document, { id: newFieldId(document), label: 'New field', type: 'decimal' }))}><Plus /> Add field</Button>
    </div>
  </>;
}
