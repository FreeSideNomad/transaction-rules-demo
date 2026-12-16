import { useState } from 'react';
import type { Field, Source } from '../../../../lib/presentation-doc';
import { describeSource } from '../../../../lib/recipe-summary';
import { DiagnosticText, useDiagnostics } from '../../diagnostics-context';

type Want = 'decimal' | 'integer' | 'date';
type Kind = 'unset' | 'field' | 'fixed' | 'percent' | 'opened_on' | 'offset';
type Unit = 'years' | 'months' | 'days';
const units: Unit[] = ['years', 'months', 'days'];

const kindLabels: Record<Kind, string> = {
  unset: 'Not set', field: 'Field', fixed: 'Fixed value', percent: 'Percent of field',
  opened_on: 'Opening date', offset: 'Opening date plus offset',
};
const kindsFor = (want: Want, allowUnset: boolean): Kind[] => [
  ...(allowUnset ? ['unset' as const] : []),
  ...(want === 'decimal' ? ['field', 'fixed', 'percent'] as const : want === 'integer' ? ['field', 'fixed'] as const
    : ['field', 'fixed', 'opened_on', 'offset'] as const),
];
const fixedLabels: Record<Want, string> = { decimal: 'Fixed value', integer: 'Fixed value', date: 'Fixed date' };

const isSimpleOffset = (source: Source | undefined) => source === undefined || source.source === 'fixed' || source.source === 'field';

// The kind the controls can show, or 'other' for a shape only the JSON editor can change.
function kindOf(value: Source | undefined, want: Want): Kind | 'other' {
  if (!value) return 'unset';
  switch (value.source) {
    case 'field': case 'fixed': return value.source;
    case 'opened_on': return want === 'date' ? 'opened_on' : 'other';
    case 'percent': return want === 'decimal' && value.of.source === 'field' ? 'percent' : 'other';
    case 'date_offset': {
      const fine = (value.from.source === 'opened_on' || value.from.source === 'field') && units.every(unit => isSimpleOffset(value[unit]));
      return want === 'date' && fine ? 'offset' : 'other';
    }
  }
}

const fieldsFor = (fields: Field[], types: Field['type'][]) => fields.filter(field => types.includes(field.type));

function FieldSelect({ label, fields, types, value, onPick, disabled, empty = 'Choose a field', tour }: {
  tour?: string; label: string; fields: Field[]; types: Field['type'][]; value: string; onPick: (id: string) => void; disabled?: boolean; empty?: string;
}) {
  return <select aria-label={label} data-tour={tour} value={value} disabled={disabled} onChange={event => onPick(event.target.value)}>
    <option value="">{empty}</option>
    {fieldsFor(fields, types).map(field => <option key={field.id} value={field.id}>{field.label || field.id}</option>)}
  </select>;
}

function OffsetControl({ label, unit, value, fields, onChange, disabled, tour }: {
  tour?: string; label: string; unit: Unit; value: Source | undefined; fields: Field[]; onChange: (next: Source | undefined) => void; disabled?: boolean;
}) {
  const mode = !value ? 'none' : value.source === 'fixed' ? 'constant' : value.source === 'field' ? 'field:' + value.field : 'none';
  const choose = (picked: string) => onChange(picked === 'none' ? undefined
    : picked === 'constant' ? { source: 'fixed', value: '0' } : { source: 'field', field: picked.slice('field:'.length) });
  return <span className="source-offset">
    <select aria-label={`${label} ${unit}`} data-tour={tour} value={mode} disabled={disabled} onChange={event => choose(event.target.value)}>
      <option value="none">{unit[0].toUpperCase() + unit.slice(1)}: none</option>
      <option value="constant">{unit[0].toUpperCase() + unit.slice(1)}: constant</option>
      {fieldsFor(fields, ['decimal', 'integer']).map(field => <option key={field.id} value={'field:' + field.id}>{field.label || field.id}</option>)}
    </select>
    {value?.source === 'fixed' && <input aria-label={`${label} ${unit} constant`} value={value.value} disabled={disabled} inputMode="decimal"
      onChange={event => onChange({ source: 'fixed', value: event.target.value })} />}
  </span>;
}

export function SourcePicker({ value, onChange, want, fields, pointer, label, disabled, allowUnset, tour }: {
  tour?: string; value: Source | undefined; onChange: (next: Source | undefined) => void; want: Want; fields: Field[];
  pointer: string; label: string; disabled?: boolean; allowUnset?: boolean;
}) {
  // A kind that needs a choice before it can be written, kept here until the choice is made.
  const [pending, setPending] = useState<'field' | 'percent'>();
  const diagnostics = useDiagnostics(pointer, true);
  const actual = kindOf(value, want);
  const kind = pending ?? actual;
  const write = (next: Source | undefined) => { setPending(undefined); onChange(next); };
  const choose = (picked: Kind) => {
    if (picked === 'field' || picked === 'percent') { setPending(picked); return; }
    if (picked === 'unset') write(undefined);
    else if (picked === 'fixed') write({ source: 'fixed', value: '' });
    else if (picked === 'opened_on') write({ source: 'opened_on' });
    else write({ source: 'date_offset', from: { source: 'opened_on' } });
  };
  const fieldTypes: Field['type'][] = want === 'decimal' ? ['decimal', 'integer'] : want === 'integer' ? ['integer'] : ['date'];
  const options = kindsFor(want, allowUnset === true || !value);
  const context = { currency: '', fieldLabel: (id: string) => fields.find(field => field.id === id)?.label ?? id, transactionLabel: (name: string) => name };

  return <div role="group" aria-label={label} className="source-picker" data-tour={tour}>
    <div className="source-controls">
      <select aria-label={label} data-tour={tour && tour + ':kind'} value={kind === 'other' ? '' : kind} disabled={disabled} {...diagnostics.props}
        onChange={event => choose(event.target.value as Kind)}>
        {kind === 'other' && <option value="">Custom</option>}
        {options.map(item => <option key={item} value={item}>{item === 'fixed' ? fixedLabels[want] : kindLabels[item]}</option>)}
      </select>
      {kind === 'field' && <FieldSelect label={label + ' field'} tour={tour && tour + ':field'} fields={fields} types={fieldTypes} disabled={disabled}
        value={value?.source === 'field' ? value.field : ''}
        onPick={id => id && write({ source: 'field', field: id })} />}
      {kind === 'fixed' && <input aria-label={label + ' value'} data-tour={tour && tour + ':value'} type={want === 'date' ? 'date' : 'text'} inputMode={want === 'date' ? undefined : want === 'integer' ? 'numeric' : 'decimal'}
        disabled={disabled} value={value?.source === 'fixed' ? value.value : ''}
        onChange={event => write({ source: 'fixed', value: event.target.value })} />}
      {kind === 'percent' && <FieldSelect label={label + ' field'} tour={tour && tour + ':field'} fields={fields} types={fieldTypes} disabled={disabled}
        value={value?.source === 'percent' && value.of.source === 'field' ? value.of.field : ''}
        onPick={id => id && write({ source: 'percent', of: { source: 'field', field: id } })} />}
      {kind === 'offset' && value?.source === 'date_offset' && <>
        <FieldSelect label={label + ' from'} tour={tour && tour + ':offset-from'} fields={fields} types={['date']} empty="Opening date" disabled={disabled}
          value={value.from.source === 'field' ? value.from.field : ''}
          onPick={id => write({ ...value, from: id ? { source: 'field', field: id } : { source: 'opened_on' } })} />
        {units.map(unit => <OffsetControl key={unit} label={label} unit={unit} tour={tour && `${tour}:offset-${unit}`} value={value[unit]} fields={fields} disabled={disabled}
          onChange={next => write({ ...value, [unit]: next })} />)}
      </>}
    </div>
    {actual === 'other' && !pending && value && <p className="hint">{describeSource(value, context)}. Edit in Advanced (JSON).</p>}
    <DiagnosticText pointer={pointer} deep />
  </div>;
}
