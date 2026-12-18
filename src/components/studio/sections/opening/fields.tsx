import { useState } from 'react';
import { emptyDocument, UNITS, type Field, type Presentation } from '../../../../lib/presentation-doc';
import { addField, moveField, newFieldId, placeField, removeField, updateField } from '../../../../lib/presentation-edit';
import { DiagnosticText } from '../../diagnostics-context';
import { EditableTable, InlineName, SectionCard, DetailsModal, TextCell, type Column } from '../../ui';
import type { SectionProps } from '../types';

export const FIELD_TYPES: [Field['type'], string][] = [['decimal', 'Decimal number'], ['integer', 'Whole number'], ['date', 'Date'], ['choice', 'Choice']];

/** Applies a pure presentation edit through the workspace. */
export const useApply = (edit: SectionProps['edit']) => (change: (p: Presentation) => Presentation) =>
  edit((c, p) => ({ configuration: c, presentation: change(p ?? emptyDocument) }));

const groupTitle = (title: string | undefined, index: number) => title || `Section ${index + 1}`;

export function FieldsCard({ presentation, readOnly, edit }: SectionProps) {
  const apply = useApply(edit);
  const [detail, setDetail] = useState<string>();
  const fields = presentation?.opening?.fields ?? [];
  const layout = presentation?.opening?.layout ?? [];
  const patch = (index: number, change: Partial<Field>) => apply(p => updateField(p, index, change));

  const columns: Column<Field>[] = [
    { key: 'label', header: 'Label', width: '17%', cell: (f, i) => <TextCell label={'Label of ' + f.id} tour={`opening-field:${f.id}:label`} value={f.label} readOnly={readOnly}
      pointer={`/opening/fields/${i}/label`} onCommit={label => patch(i, { label })} /> },
    { key: 'type', header: 'Type', width: '14%', cell: (f, i) => <select aria-label={'Type of ' + f.id} data-tour={`opening-field:${f.id}:type`} value={f.type} disabled={readOnly}
      onChange={event => patch(i, { type: event.target.value as Field['type'] })}>
      {FIELD_TYPES.map(([value, text]) => <option key={value} value={value}>{text}</option>)}</select> },
    { key: 'unit', header: 'Unit', width: '11%', cell: (f, i) => <select aria-label={'Unit of ' + f.id} data-tour={`opening-field:${f.id}:unit`} value={f.unit ?? ''} disabled={readOnly}
      onChange={event => patch(i, { unit: (event.target.value || undefined) as Field['unit'] })}>
      <option value="">None</option>{UNITS.map(unit => <option key={unit} value={unit}>{unit}</option>)}</select> },
    { key: 'required', header: 'Required', width: '8%', cell: (f, i) => <label className="studio-check-cell"><input type="checkbox" aria-label={'Required for ' + f.id} data-tour={`opening-field:${f.id}:required`} disabled={readOnly}
      checked={Boolean(f.required)} onChange={event => patch(i, { required: event.target.checked || undefined })} /></label> },
    { key: 'limits', header: 'Limits', width: '16%', cell: (f, i) => <span className="studio-limits">
      <TextCell label={'Minimum of ' + f.id} tour={`opening-field:${f.id}:min`} value={f.min ?? ''} readOnly={readOnly} inputMode="decimal" pointer={`/opening/fields/${i}/min`} onCommit={min => patch(i, { min })} />
      <TextCell label={'Maximum of ' + f.id} value={f.max ?? ''} readOnly={readOnly} inputMode="decimal" pointer={`/opening/fields/${i}/max`} onCommit={max => patch(i, { max })} />
    </span> },
    { key: 'default', header: 'Default', width: '12%', cell: (f, i) => <TextCell label={'Default of ' + f.id} tour={`opening-field:${f.id}:default`} value={f.default ?? ''} readOnly={readOnly}
      pointer={`/opening/fields/${i}/default`} onCommit={value => patch(i, { default: value })} /> },
    { key: 'group', header: 'Group', width: '14%', cell: f => {
      const at = layout.findIndex(g => g.fields.includes(f.id));
      return <select aria-label={'Group of ' + f.id} value={at < 0 ? '' : String(at)} disabled={readOnly || layout.length === 0}
        onChange={event => apply(p => placeField(p, f.id, event.target.value === '' ? undefined : Number(event.target.value)))}>
        <option value="">{layout.length === 0 ? 'Default' : 'None'}</option>
        {layout.map((g, i) => <option key={i} value={String(i)}>{groupTitle(g.title, i)}</option>)}
      </select>;
    } },
  ];

  const detailIndex = detail === undefined ? -1 : fields.findIndex(f => f.id === detail);
  return <SectionCard title="Fields" tour="opening-fields" summary="What the person opening the account fills in.">
    <EditableTable label="Fields" columns={columns} rows={fields} rowKey={(_, i) => String(i)} readOnly={readOnly}
      rowTour={f => 'opening-field:' + f.id} rowMenuTour={f => `opening-field:${f.id}:menu`} empty="No fields yet." addLabel="Add field" addTour="opening-fields:add"
      onAdd={() => apply(p => addField(p, { id: newFieldId(p), label: '', type: 'decimal' }))}
      rowMenu={(f, i) => [
        { label: 'Move up', disabled: i === 0, onSelect: () => apply(p => moveField(p, i, -1)) },
        { label: 'Move down', disabled: i === fields.length - 1, onSelect: () => apply(p => moveField(p, i, 1)) },
        { label: 'Remove', onSelect: () => { if (detail === f.id) setDetail(undefined); apply(p => removeField(p, i)); } },
        { label: 'Details', tour: `opening-field:${f.id}:details`, onSelect: () => setDetail(f.id) },
      ]} />
    <DetailsModal title={detailIndex >= 0 ? 'Field ' + fields[detailIndex].id : 'Field'} open={detailIndex >= 0} onClose={() => setDetail(undefined)}>
      {detailIndex >= 0 && <FieldPanel field={fields[detailIndex]} index={detailIndex} readOnly={readOnly} patch={change => patch(detailIndex, change)}
        rename={to => {
          if (!to.trim()) return 'A field needs an id.';
          if (fields.some((f, i) => i !== detailIndex && f.id === to)) return `There is already a field ${to}.`;
          const from = fields[detailIndex].id;
          patch(detailIndex, { id: to });
          setDetail(current => current === from ? to : current);
          return undefined;
        }} />}
    </DetailsModal>
  </SectionCard>;
}

function FieldPanel({ field, index, patch, rename, readOnly }:
  { field: Field; index: number; patch: (change: Partial<Field>) => void; rename: (to: string) => string | undefined; readOnly: boolean }) {
  const base = `/opening/fields/${index}`;
  const options = field.options ?? [];
  const setOptions = (next: NonNullable<Field['options']>) => patch({ options: next.length ? next : undefined });
  const optionColumns: Column<NonNullable<Field['options']>[number]>[] = [
    { key: 'value', header: 'Value', width: '45%', cell: (o, i) => <TextCell label={`Value of option ${i + 1}`} value={o.value} readOnly={readOnly}
      pointer={`${base}/options/${i}/value`} onCommit={value => setOptions(options.map((x, at) => at === i ? { ...x, value } : x))} /> },
    { key: 'label', header: 'Label', width: '45%', cell: (o, i) => <TextCell label={`Label of option ${i + 1}`} value={o.label} readOnly={readOnly}
      pointer={`${base}/options/${i}/label`} onCommit={label => setOptions(options.map((x, at) => at === i ? { ...x, label } : x))} /> },
  ];
  return <div className="studio-panel-fields">
    <div className="studio-field"><span className="studio-field-label">Id</span>
      <InlineName label={'field ' + field.id} value={field.id} tour={`opening-field:${field.id}:name`} readOnly={readOnly} onRename={rename} /></div>
    <div className="studio-field"><span className="studio-field-label">Help text</span>
      <TextCell label={'Help of ' + field.id} value={field.help ?? ''} readOnly={readOnly} pointer={base + '/help'} onCommit={help => patch({ help })} /></div>
    <div className="studio-field"><span className="studio-field-label">Fixed value</span>
      <TextCell label={'Fixed value of ' + field.id} value={field.fixed ?? ''} readOnly={readOnly} pointer={base + '/fixed'} onCommit={fixed => patch({ fixed })} /></div>
    {field.type === 'choice' && <>
      <h3>Options</h3>
      <EditableTable label={'Options of ' + field.id} columns={optionColumns} rows={options} rowKey={(_, i) => String(i)} readOnly={readOnly}
        empty="No options yet." addLabel="Add option" onAdd={() => setOptions([...options, { value: '', label: '' }])}
        rowMenu={(_, i) => [{ label: 'Remove option', onSelect: () => setOptions(options.filter((__, at) => at !== i)) }]} />
      <DiagnosticText pointer={base + '/options'} deep />
    </>}
    <DiagnosticText pointer={base} />
  </div>;
}
