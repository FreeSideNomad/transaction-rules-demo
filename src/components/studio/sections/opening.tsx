import { useState } from 'react';
import { accountCurrencies } from '../../../lib/account-money';
import { defaultChange, nextOverrideId, overrideNames } from '../../../lib/override-template';
import { modeLabels } from '../../../lib/presentation';
import type { Group, Opening, Step } from '../../../lib/presentation-doc';
import { DropdownMenu } from 'radix-ui';
import { MoreHorizontal, Plus } from 'lucide-react';
import { describeSource } from '../../../lib/recipe-summary';
import { addGroupKeepingFields, moveGroup, moveItem, removeGroup, setSteps, updateGroup, updateOpening } from '../../../lib/presentation-edit';
import { OpeningForm } from '../../opening-form';
import { Button } from '../../ui/button';
import { DiagnosticText, useDiagnostics } from '../diagnostics-context';
import { StepFields } from './opening/step-fields';
import { EditableTable, SectionCard, SidePanel, TextCell, type Column } from '../ui';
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
  const add = () => apply(addGroupKeepingFields);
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

const STEP_KINDS: [Step['kind'], string][] = [['solve', 'Solve step'], ['advance', 'Advance step'], ['override', 'Override step']];

function StepsCard({ presentation, configuration, readOnly, edit }: SectionProps) {
  const apply = useApply(edit);
  const [open, setOpen] = useState<number>();
  const steps = presentation?.opening?.steps ?? [];
  const fields = presentation?.opening?.fields ?? [];
  const names = overrideNames(configuration);
  const context = { currency: '', fieldLabel: (id: string) => fields.find(f => f.id === id)?.label || id, transactionLabel: (name: string) => name };
  const summary = (step: Step) => step.kind === 'solve' ? 'Solve instalments from ' + describeSource(step.from, context)
    : step.kind === 'advance' ? 'Run day ends up to ' + describeSource(step.to, context)
      : `Override ${step.id || '(no id)'} from ${describeSource(step.from, context)}`;
  const write = (next: Step[]) => apply(p => setSteps(p, next));
  const add = (kind: Step['kind']) => {
    const step: Step = kind === 'solve' ? { kind, from: { source: 'opened_on' }, adjust_final: true }
      : kind === 'advance' ? { kind, to: { source: 'opened_on' } }
        : { kind, id: nextOverrideId(steps), from: { source: 'opened_on' }, change: defaultChange('rate', names) };
    write([...steps, step]);
  };
  return <SectionCard title="Steps" tour="opening-steps" summary="What runs on the account right after it opens, in order."
    actions={!readOnly && <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild><Button type="button" variant="outline" data-tour="studio:opening-steps:add"><Plus />Add step</Button></DropdownMenu.Trigger>
      <DropdownMenu.Portal><DropdownMenu.Content className="studio-menu" align="end" sideOffset={4}>
        {STEP_KINDS.map(([kind, text]) => <DropdownMenu.Item key={kind} className="studio-menu-item" data-tour={`studio:opening-steps:add:${kind}`} onSelect={() => add(kind)}>{text}</DropdownMenu.Item>)}
      </DropdownMenu.Content></DropdownMenu.Portal>
    </DropdownMenu.Root>}>
    {steps.length === 0 ? <div className="studio-empty">No steps run after the account opens.</div>
      : <ol className="studio-rule-cards">{steps.map((step, index) => <li key={index} className="studio-step">
        <button type="button" className="studio-rule-card" data-tour={'step:' + index} data-kind={step.kind} aria-label={`Step ${index + 1}: ${summary(step)}`}
          onClick={() => setOpen(index)}><strong>{STEP_KINDS.find(([k]) => k === step.kind)?.[1]}</strong><span>{summary(step)}</span></button>
        {!readOnly && <DropdownMenu.Root>
          <DropdownMenu.Trigger asChild><Button type="button" variant="ghost" size="icon-sm" aria-label={`More for step ${index + 1}`}><MoreHorizontal /></Button></DropdownMenu.Trigger>
          <DropdownMenu.Portal><DropdownMenu.Content className="studio-menu" align="end" sideOffset={4}>
            <DropdownMenu.Item className="studio-menu-item" disabled={index === 0} onSelect={() => { setOpen(undefined); write(moveItem(steps, index, -1)); }}>Move up</DropdownMenu.Item>
            <DropdownMenu.Item className="studio-menu-item" disabled={index === steps.length - 1} onSelect={() => { setOpen(undefined); write(moveItem(steps, index, 1)); }}>Move down</DropdownMenu.Item>
            <DropdownMenu.Item className="studio-menu-item" onSelect={() => { setOpen(undefined); write(steps.filter((_, i) => i !== index)); }}>Remove</DropdownMenu.Item>
          </DropdownMenu.Content></DropdownMenu.Portal>
        </DropdownMenu.Root>}
      </li>)}</ol>}
    <SidePanel title={open === undefined ? 'Step' : 'Step ' + (open + 1)} open={open !== undefined && open < steps.length} onClose={() => setOpen(undefined)}>
      {open !== undefined && steps[open] && <div className="studio-panel-fields">
        <StepFields step={steps[open]} index={open} steps={steps} fields={fields} disabled={readOnly} names={names}
          replace={(index, step) => write(steps.map((item, i) => i === index ? step : item))}
          onRemove={() => { setOpen(undefined); write(steps.filter((_, i) => i !== open)); }} />
      </div>}
    </SidePanel>
  </SectionCard>;
}

function Preview({ display, previewState, showProblems }: SectionProps) {
  return <section className="studio-card" aria-label="Opening form preview">
    <header><div><h2>Preview</h2><p>The real opening form, as it will look. Nothing here can be submitted.</p></div></header>
    {display
      ? <OpeningForm display={display} busy={false} errors={{}} onSubmit={() => undefined} onEdit={() => undefined} preview submitLabel="Open account" />
      : previewState === 'invalid'
        ? <p className="studio-empty">Fix the problems listed to see the form.{showProblems && <> <Button type="button" variant="outline" size="sm" onClick={showProblems}>Show the problems</Button></>}</p>
        : previewState === 'unreachable' ? <p className="studio-empty" role="status">Couldn't validate, so there is no form to show yet.</p>
          : previewState === 'checking' ? <p className="studio-empty" role="status">Checking…</p>
            : <p className="studio-empty">No preview for this revision.</p>}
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
