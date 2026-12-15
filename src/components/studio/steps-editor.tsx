import { useRef } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { setSteps } from '../../lib/presentation-edit';
import type { Presentation, Step } from '../../lib/presentation-doc';
import { Button } from '../ui/button';
import { DiagnosticText } from './diagnostics-context';
import { SourcePicker } from './source-picker';

export function StepsEditor({ document, onChange, disabled }: { document: Presentation; onChange: (next: Presentation) => void; disabled: boolean }) {
  const steps = document.opening?.steps ?? [];
  const fields = document.opening?.fields ?? [];
  // Stable keys, kept in step with add and remove, so a picker's local state stays with its step.
  const keys = useRef<number[]>([]);
  const counter = useRef(0);
  while (keys.current.length < steps.length) keys.current.push(++counter.current);
  keys.current.length = steps.length;
  const replace = (index: number, step: Step) => onChange(setSteps(document, steps.map((item, i) => i === index ? step : item)));
  const add = (step: Step) => { keys.current.push(++counter.current); onChange(setSteps(document, [...steps, step])); };

  return <>
    {steps.length === 0 && <p className="hint">No steps run after the account opens.</p>}
    {steps.map((step, index) => {
      const n = index + 1;
      const pointer = '/opening/steps/' + index;
      return <div key={keys.current[index]} className="layout-group">
        <div className="actions">
          <select aria-label={`Kind for step ${n}`} value={step.kind} disabled={disabled}
            onChange={event => replace(index, event.target.value === 'solve'
              ? { kind: 'solve', from: { source: 'opened_on' }, adjust_final: true } : { kind: 'advance', to: { source: 'opened_on' } })}>
            <option value="solve">Solve instalments</option>
            <option value="advance">Run day ends</option>
            {step.kind === 'override' && <option value="override">Add override</option>}
          </select>
          <Button type="button" variant="ghost" size="icon-xs" aria-label={`Remove step ${n}`} disabled={disabled}
            onClick={() => { keys.current.splice(index, 1); onChange(setSteps(document, steps.filter((_, i) => i !== index))); }}><Trash2 /></Button>
        </div>
        {step.kind === 'solve' ? <>
          <SourcePicker want="date" fields={fields} disabled={disabled} label={`From for step ${n}`} pointer={pointer + '/from'}
            value={step.from} onChange={next => next && replace(index, { ...step, from: next })} />
          <label className="check"><input type="checkbox" aria-label={`Adjust final instalment for step ${n}`} checked={step.adjust_final} disabled={disabled}
            onChange={event => replace(index, { ...step, adjust_final: event.target.checked })} /> Adjust final instalment</label>
        </> : step.kind === 'advance' ? <SourcePicker want="date" fields={fields} disabled={disabled} label={`To for step ${n}`} pointer={pointer + '/to'}
          value={step.to} onChange={next => next && replace(index, { ...step, to: next })} />
          : <p className="hint">Override {step.id} is kept as written. Editing it comes with the override editor.</p>}
        <DiagnosticText pointer={pointer} />
        <DiagnosticText pointer={pointer + '/adjust_final'} />
      </div>;
    })}
    <div className="actions">
      <Button type="button" variant="outline" size="sm" disabled={disabled}
        onClick={() => add({ kind: 'solve', from: { source: 'opened_on' }, adjust_final: true })}><Plus /> Add solve step</Button>
      <Button type="button" variant="outline" size="sm" disabled={disabled}
        onClick={() => add({ kind: 'advance', to: { source: 'opened_on' } })}><Plus /> Add advance step</Button>
    </div>
  </>;
}
