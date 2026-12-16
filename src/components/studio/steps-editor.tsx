import { useRef } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { setSteps } from '../../lib/presentation-edit';
import type { Field, Presentation, Step } from '../../lib/presentation-doc';
import { defaultChange, nextOverrideId, type OverrideNames } from '../../lib/override-template';
import { Button } from '../ui/button';
import { DiagnosticText } from './diagnostics-context';
import { OverrideStepEditor } from './override-step-editor';
import { SourcePicker } from './source-picker';

const noNames: OverrideNames = { rates: [], schedules: [], transactionTypes: [], rules: [] };
const newSolve = (): Step => ({ kind: 'solve', from: { source: 'opened_on' }, adjust_final: true });

type Solve = Extract<Step, { kind: 'solve' }>;
type Fixed = NonNullable<Solve['fixed']>[number];

function FixedInstalments({ step, n, pointer, fields, disabled, onChange }: {
  step: Solve; n: number; pointer: string; fields: Field[]; disabled: boolean; onChange: (next: Solve) => void;
}) {
  const rows = step.fixed ?? [];
  // Stable keys, so a picker's local state stays with its row.
  const keys = useRef<number[]>([]);
  const counter = useRef(0);
  while (keys.current.length < rows.length) keys.current.push(++counter.current);
  keys.current.length = rows.length;
  const write = (next: Fixed[]) => onChange({ ...step, fixed: next.length ? next : undefined });
  const edit = (index: number, row: Fixed) => write(rows.map((item, i) => i === index ? row : item));
  return <div className="fixed-instalments">
    {rows.map((row, index) => {
      const j = index + 1;
      const at = `${pointer}/fixed/${index}`;
      return <div key={keys.current[index]} className="actions">
        <select aria-label={`Fixed instalment position ${j} for step ${n}`} value={row.at} disabled={disabled}
          onChange={event => edit(index, { ...row, at: event.target.value as Fixed['at'] })}>
          <option value="first">First</option><option value="last">Last</option>
        </select>
        <SourcePicker want="integer" allowUnset fields={fields} disabled={disabled} label={`Count for fixed instalment ${j} of step ${n}`}
          pointer={at + '/count'} value={row.count} onChange={next => edit(index, { at: row.at, amount: row.amount, ...(next && { count: next }) })} />
        <SourcePicker want="decimal" fields={fields} disabled={disabled} label={`Amount for fixed instalment ${j} of step ${n}`}
          pointer={at + '/amount'} value={row.amount} onChange={next => next && edit(index, { ...row, amount: next })} />
        <Button type="button" variant="ghost" size="icon-xs" aria-label={`Remove fixed instalment ${j} of step ${n}`} disabled={disabled}
          onClick={() => { keys.current.splice(index, 1); write(rows.filter((_, i) => i !== index)); }}><Trash2 /></Button>
        <DiagnosticText pointer={at} />
      </div>;
    })}
    <Button type="button" variant="outline" size="sm" disabled={disabled} aria-label={`Add fixed instalment to step ${n}`}
      onClick={() => { keys.current.push(++counter.current); write([...rows, { at: 'last', amount: { source: 'fixed', value: '0' } }]); }}><Plus /> Add fixed instalment</Button>
  </div>;
}

/** The controls of one step: its kind, what it needs, and Remove. Shared by the list below and the new Studio's step panel. */
export function StepFields({ step, index, steps, fields, disabled, names = noNames, replace, onRemove }: {
  step: Step; index: number; steps: Step[]; fields: Field[]; disabled: boolean; names?: OverrideNames;
  replace: (index: number, step: Step) => void; onRemove: () => void;
}) {
  const newOverride = (others: Step[]): Step => ({ kind: 'override', id: nextOverrideId(others), from: { source: 'opened_on' }, change: defaultChange('rate', names) });
  const n = index + 1;
  const pointer = '/opening/steps/' + index;
  return <>
        <div className="actions">
          <select aria-label={`Kind for step ${n}`} value={step.kind} disabled={disabled}
            onChange={event => replace(index, event.target.value === 'solve' ? newSolve()
              : event.target.value === 'override' ? newOverride(steps.filter((_, i) => i !== index)) : { kind: 'advance', to: { source: 'opened_on' } })}>
            <option value="solve">Solve instalments</option>
            <option value="advance">Run day ends</option>
            <option value="override">Add account override</option>
          </select>
          <Button type="button" variant="ghost" size="icon-xs" aria-label={`Remove step ${n}`} disabled={disabled}
            onClick={onRemove}><Trash2 /></Button>
        </div>
        {step.kind === 'solve' ? <>
          <SourcePicker want="date" fields={fields} disabled={disabled} label={`From for step ${n}`} pointer={pointer + '/from'}
            value={step.from} onChange={next => next && replace(index, { ...step, from: next })} />
          <label className="check"><input type="checkbox" aria-label={`Adjust final instalment for step ${n}`} checked={step.adjust_final} disabled={disabled}
            onChange={event => replace(index, { ...step, adjust_final: event.target.checked })} /> Adjust final instalment</label>
          <FixedInstalments step={step} n={n} pointer={pointer} fields={fields} disabled={disabled} onChange={replace.bind(null, index)} />
        </> : step.kind === 'advance' ? <SourcePicker want="date" fields={fields} disabled={disabled} label={`To for step ${n}`} pointer={pointer + '/to'}
          value={step.to} onChange={next => next && replace(index, { ...step, to: next })} />
          : <>
            <label>Id <input aria-label={`Id for step ${n}`} value={step.id ?? ''} disabled={disabled}
              onChange={event => replace(index, { ...step, id: event.target.value })} /></label>
            <DiagnosticText pointer={pointer + '/id'} />
            <SourcePicker want="date" fields={fields} disabled={disabled} label={`From for step ${n}`} pointer={pointer + '/from'}
              value={step.from} onChange={next => next && replace(index, { ...step, from: next })} />
            <SourcePicker want="date" allowUnset fields={fields} disabled={disabled} label={`Ends before for step ${n}`} pointer={pointer + '/to'}
              value={step.to} onChange={next => replace(index, { id: step.id, kind: 'override', from: step.from, change: step.change, ...(next && { to: next }) })} />
            <OverrideStepEditor change={step.change} names={names} fields={fields} pointer={pointer + '/change'} step={n} disabled={disabled}
              onChange={change => replace(index, { ...step, change })} />
          </>}
        <DiagnosticText pointer={pointer} />
        <DiagnosticText pointer={pointer + '/adjust_final'} />
  </>;
}

export function StepsEditor({ document, onChange, disabled, names = noNames }: {
  document: Presentation; onChange: (next: Presentation) => void; disabled: boolean; names?: OverrideNames;
}) {
  const steps = document.opening?.steps ?? [];
  const fields = document.opening?.fields ?? [];
  // Stable keys, kept in step with add and remove, so a picker's local state stays with its step.
  const keys = useRef<number[]>([]);
  const counter = useRef(0);
  while (keys.current.length < steps.length) keys.current.push(++counter.current);
  keys.current.length = steps.length;
  const replace = (index: number, step: Step) => onChange(setSteps(document, steps.map((item, i) => i === index ? step : item)));
  const newOverride = (others: Step[]): Step => ({ kind: 'override', id: nextOverrideId(others), from: { source: 'opened_on' }, change: defaultChange('rate', names) });
  const add = (step: Step) => { keys.current.push(++counter.current); onChange(setSteps(document, [...steps, step])); };

  return <>
    {steps.length === 0 && <p className="hint">No steps run after the account opens.</p>}
    {steps.map((step, index) => {
      return <div key={keys.current[index]} className="layout-group">
        <StepFields step={step} index={index} steps={steps} fields={fields} disabled={disabled} names={names} replace={replace}
          onRemove={() => { keys.current.splice(index, 1); onChange(setSteps(document, steps.filter((_, i) => i !== index))); }} />
      </div>;
    })}
    <div className="actions">
      <Button type="button" variant="outline" size="sm" disabled={disabled}
        onClick={() => add(newSolve())}><Plus /> Add solve step</Button>
      <Button type="button" variant="outline" size="sm" disabled={disabled}
        onClick={() => add({ kind: 'advance', to: { source: 'opened_on' } })}><Plus /> Add advance step</Button>
      <Button type="button" variant="outline" size="sm" disabled={disabled}
        onClick={() => add(newOverride(steps))}><Plus /> Add override step</Button>
    </div>
  </>;
}
