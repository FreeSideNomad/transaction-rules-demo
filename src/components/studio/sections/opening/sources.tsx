import { useState } from 'react';
import type { Field, Presentation, Source } from '../../../../lib/presentation-doc';
import { labelWithin } from '../../../../lib/presentation';
import { setSource } from '../../../../lib/presentation-edit';
import { DiagnosticText } from '../../diagnostics-context';
import { OpeningTransactionEditor } from './opening-transaction-editor';
import { EditableTable, SectionCard, type Column } from '../../ui';
import { SourcePicker } from './source-picker';
import type { SectionProps } from '../types';
import { useApply } from './fields';

type Kind = 'none' | 'field' | 'fixed' | 'formula';
type Row = { kind: 'properties' | 'dates'; name: string; label: string };

const KINDS: [Kind, string][] = [['field', 'Field'], ['fixed', 'Fixed value'], ['formula', 'Formula'], ['none', 'Not set']];
const kindOf = (source: Source | undefined): Kind => !source ? 'none' : source.source === 'field' || source.source === 'fixed' ? source.source : 'formula';
const types = (kind: Row['kind']): Field['type'][] => kind === 'dates' ? ['date'] : ['decimal', 'integer'];

export function SourcesCard({ presentation, names, display, readOnly, edit }: SectionProps) {
  const apply = useApply(edit);
  // A kind that needs a field before it can be written stays here until one is chosen.
  const [pending, setPending] = useState<Partial<Record<string, 'field'>>>({});
  const fields = presentation?.opening?.fields ?? [];
  const rows: Row[] = names ? [
    ...names.properties.map((name): Row => ({ kind: 'properties', name, label: labelWithin(display?.properties ?? [], presentation?.properties, name) })),
    ...names.dates.map((name): Row => ({ kind: 'dates', name, label: labelWithin(display?.dates ?? [], presentation?.dates, name) })),
  ] : [];
  const sourceOf = (row: Row): Source | undefined => presentation?.opening?.[row.kind]?.[row.name];
  const write = (row: Row, source: Source | undefined) => apply(p => setSource(p, row.kind, row.name, source));
  const key = (row: Row) => row.kind + ':' + row.name;
  const tour = (row: Row) => `source:${row.kind === 'dates' ? 'date' : 'property'}:${row.name}`;
  const choices = (row: Row) => fields.filter(f => types(row.kind).includes(f.type));

  const choose = (row: Row, kind: Kind) => {
    setPending(({ [key(row)]: _gone, ...rest }) => rest);
    if (kind === 'none') write(row, undefined);
    else if (kind === 'fixed') write(row, { source: 'fixed', value: '' });
    else if (kind === 'field') {
      const first = choices(row)[0];
      if (first) write(row, { source: 'field', field: first.id }); else setPending(p => ({ ...p, [key(row)]: 'field' }));
    } else write(row, row.kind === 'dates' ? { source: 'date_offset', from: { source: 'opened_on' } }
      : choices(row)[0] ? { source: 'percent', of: { source: 'field', field: choices(row)[0].id } } : undefined);
  };

  const columns: Column<Row>[] = [
    { key: 'name', header: 'Value', width: '24%', cell: row => <span><code>{row.name}</code>{row.label !== row.name && <small className="studio-muted"> {row.label}</small>}</span> },
    { key: 'from', header: 'Comes from', width: '22%', cell: row => {
      const shown: Kind = pending[key(row)] ?? kindOf(sourceOf(row));
      return <select aria-label="Comes from" data-tour={tour(row) + ':comes-from'} value={shown} disabled={readOnly} onChange={event => choose(row, event.target.value as Kind)}>
        {KINDS.map(([value, text]) => <option key={value} value={value} disabled={value === 'formula' && row.kind === 'properties' && choices(row).length === 0}>{text}</option>)}
      </select>;
    } },
    { key: 'value', header: 'Detail', width: '54%', cell: row => {
      const source = sourceOf(row);
      const shown: Kind = pending[key(row)] ?? kindOf(source);
      const pointer = `/opening/${row.kind}/${row.name}`;
      return <>
        {shown === 'field' && <select aria-label={'Field for ' + row.name} data-tour={tour(row) + ':field'} disabled={readOnly} value={source?.source === 'field' ? source.field : ''}
          onChange={event => { if (event.target.value) { setPending(({ [key(row)]: _gone, ...rest }) => rest); write(row, { source: 'field', field: event.target.value }); } }}>
          <option value="">Choose a field</option>
          {choices(row).map(f => <option key={f.id} value={f.id}>{f.label || f.id}</option>)}
        </select>}
        {shown === 'fixed' && <input aria-label={'Fixed value for ' + row.name} data-tour={tour(row) + ':value'} disabled={readOnly} value={source?.source === 'fixed' ? source.value : ''}
          type={row.kind === 'dates' ? 'date' : 'text'} inputMode={row.kind === 'dates' ? undefined : 'decimal'}
          onChange={event => write(row, { source: 'fixed', value: event.target.value })} />}
        {shown === 'formula' && <SourcePicker want={row.kind === 'dates' ? 'date' : 'decimal'} label={'Formula for ' + row.name} tour={tour(row) + ':formula'} pointer={pointer} fields={fields}
          disabled={readOnly} allowUnset value={source} onChange={next => write(row, next)} />}
        {shown !== 'formula' && <DiagnosticText pointer={pointer} deep />}
      </>;
    } },
  ];

  const change = (next: Presentation) => edit((c, p) => ({ configuration: c, presentation: next ?? p }));
  return <SectionCard title="Where values come from" tour="opening-sources"
    summary="How the account gets the properties and dates the engine needs, and the transaction it opens with.">
    {!names ? <div className="studio-empty">Loading the engine names…</div>
      : rows.length === 0 ? <div className="studio-empty">This Account Type has no properties or dates to fill in.</div>
        : <EditableTable label="Where values come from" columns={columns} rows={rows} rowKey={key} rowTour={tour} readOnly={readOnly} />}
    <h3>Opening transaction</h3>
    <OpeningTransactionEditor document={presentation ?? { presentation_version: 1 }} names={names} display={display} disabled={readOnly} onChange={change} />
  </SectionCard>;
}
