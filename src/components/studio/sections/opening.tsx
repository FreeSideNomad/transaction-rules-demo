import { useState } from 'react';
import { accountCurrencies } from '../../../lib/account-money';
import { overrideNames } from '../../../lib/override-template';
import { modeLabels } from '../../../lib/presentation';
import { emptyDocument, type Group, type Opening } from '../../../lib/presentation-doc';
import { addGroup, moveGroup, removeGroup, updateGroup, updateOpening } from '../../../lib/presentation-edit';
import { OpeningForm } from '../../opening-form';
import { Button } from '../../ui/button';
import { DiagnosticText, useDiagnostics } from '../diagnostics-context';
import { StepsEditor } from '../steps-editor';
import { EditableTable, SectionCard, TextCell, type Column } from '../ui';
import { FieldsCard, useApply } from './opening/fields';
import { SourcesCard } from './opening/sources';
import type { SectionProps } from './types';

function OpeningCard({ presentation, names, readOnly, edit }: SectionProps) {
  const apply = useApply(edit);
  const opening = presentation?.opening ?? {};
  const patch = (change: Partial<Opening>) => apply(p => updateOpening(p, change));
  const modes = names?.modes ?? [];
  const chosen = opening.modes ?? modes;
  const toggle = (mode: (typeof modes)[number], on: boolean) => {
    const next = modes.filter(item => item === mode ? on : chosen.includes(item));
    patch({ modes: next.length === modes.length ? undefined : next });
  };
  const currency = (key: 'default' | 'fixed', value: string) => patch({ currency: { ...opening.currency, [key]: value || undefined } });
  const openedOn = opening.opened_on_default;
  // An empty date is not written, so choosing "A date" is remembered here until one is typed.
  const [picking, setPicking] = useState(false);
  const openedKind = openedOn === 'today' ? 'today' : openedOn || picking ? 'date' : 'none';
  const dModes = useDiagnostics('/opening/modes', true);
  const dOpened = useDiagnostics('/opening/opened_on_default');
  return <SectionCard title="Opening" tour="opening-general" summary="Which modes an account can open in, its currency and opening date.">
    <div className="studio-panel-fields">
      <div className="studio-field"><span className="studio-field-label">Modes</span>
        {names ? <div className="studio-check-row" {...dModes.props}>{modes.map(mode =>
          <label key={mode} className="studio-check"><input type="checkbox" checked={chosen.includes(mode)} disabled={readOnly || (chosen.includes(mode) && chosen.length === 1)}
            onChange={event => toggle(mode, event.target.checked)} />{modeLabels[mode]}</label>)}</div>
          : <span className="studio-muted">Loading the engine names…</span>}
        <DiagnosticText pointer="/opening/modes" deep />
      </div>
      <div className="studio-field"><span className="studio-field-label">Default currency</span>
        <select aria-label="Default currency" value={opening.currency?.default ?? ''} disabled={readOnly} onChange={event => currency('default', event.target.value)}>
          <option value="">Engine default</option>{accountCurrencies.map(code => <option key={code} value={code}>{code}</option>)}</select></div>
      <div className="studio-field"><span className="studio-field-label">Fixed currency</span>
        <select aria-label="Fixed currency" value={opening.currency?.fixed ?? ''} disabled={readOnly} onChange={event => currency('fixed', event.target.value)}>
          <option value="">Not fixed</option>{accountCurrencies.map(code => <option key={code} value={code}>{code}</option>)}</select>
        <DiagnosticText pointer="/opening/currency" deep /></div>
      <div className="studio-field"><span className="studio-field-label">Opening date default</span>
        <select aria-label="Opening date default" value={openedKind} disabled={readOnly} {...dOpened.props}
          onChange={event => { setPicking(event.target.value === 'date'); patch({ opened_on_default: event.target.value === 'today' ? 'today' : undefined }); }}>
          <option value="none">None</option><option value="today">Today</option><option value="date">A date</option></select>
        {openedKind === 'date' && <input type="date" aria-label="Opening date default date" value={openedOn ?? ''} disabled={readOnly}
          onChange={event => patch({ opened_on_default: event.target.value })} />}
        <DiagnosticText pointer="/opening/opened_on_default" /></div>
    </div>
  </SectionCard>;
}

function GroupsCard({ presentation, readOnly, edit }: SectionProps) {
  const apply = useApply(edit);
  const fields = presentation?.opening?.fields ?? [];
  const layout = presentation?.opening?.layout ?? [];
  const labelOf = (id: string) => fields.find(f => f.id === id)?.label || id;
  const columns: Column<Group>[] = [
    { key: 'title', header: 'Title', width: '40%', cell: (g, i) => <TextCell label={`Title of group ${i + 1}`} value={g.title ?? ''} readOnly={readOnly}
      pointer={`/opening/layout/${i}/title`} onCommit={title => apply(p => updateGroup(p, i, { title: title || undefined }))} /> },
    { key: 'fields', header: 'Fields', width: '52%', cell: g => <span>{g.fields.length ? g.fields.map(labelOf).join(', ') : <span className="studio-muted">No fields</span>}</span> },
  ];
  // The first group takes the fields that were laid out by default, so adding it hides nothing.
  const add = () => apply(p => {
    const first = (p.opening?.layout ?? []).length === 0;
    const next = addGroup(p);
    return first ? updateGroup(next, 0, { fields: (p.opening?.fields ?? []).map(f => f.id) }) : next;
  });
  return <SectionCard title="Groups" tour="opening-groups" summary="Sections of the form, in order. Without any, the form lists every field.">
    <EditableTable label="Groups" columns={columns} rows={layout} rowKey={(_, i) => String(i)} readOnly={readOnly} empty="No groups: the form lists every field in one section."
      addLabel="Add group" onAdd={add}
      rowMenu={(_, i) => [
        { label: 'Move up', disabled: i === 0, onSelect: () => apply(p => moveGroup(p, i, -1)) },
        { label: 'Move down', disabled: i === layout.length - 1, onSelect: () => apply(p => moveGroup(p, i, 1)) },
        { label: 'Remove', onSelect: () => apply(p => removeGroup(p, i)) },
      ]} />
    <DiagnosticText pointer="/opening/layout" deep />
  </SectionCard>;
}

function StepsCard({ presentation, configuration, readOnly, edit }: SectionProps) {
  return <SectionCard title="Steps" tour="opening-steps" summary="What runs on the account right after it opens, in order.">
    <StepsEditor document={presentation ?? emptyDocument} disabled={readOnly} names={overrideNames(configuration)}
      onChange={next => edit((c, p) => ({ configuration: c, presentation: next ?? p }))} />
  </SectionCard>;
}

function Preview({ display, showProblems }: SectionProps) {
  return <section className="studio-card" aria-label="Opening form preview">
    <header><div><h2>Preview</h2><p>The real opening form, as it will look. Nothing here can be submitted.</p></div></header>
    {display
      ? <OpeningForm display={display} busy={false} errors={{}} onSubmit={() => undefined} onEdit={() => undefined} preview submitLabel="Open account" />
      : <p className="studio-empty">Fix the problems listed to see the form.{showProblems && <> <Button type="button" variant="outline" size="sm" onClick={showProblems}>Show the problems</Button></>}</p>}
  </section>;
}

export function OpeningSection(props: SectionProps) {
  return <div className="studio-split">
    <div className="studio-column">
      <OpeningCard {...props} />
      <FieldsCard {...props} />
      <GroupsCard {...props} />
      <SourcesCard {...props} />
      <StepsCard {...props} />
    </div>
    <Preview {...props} />
  </div>;
}
