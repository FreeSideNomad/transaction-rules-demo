import type { Action } from '../../lib/presentation-doc';
import { actionInputs } from '../../lib/presentation-edit';
import { DiagnosticText, useDiagnostics } from './diagnostics-context';

type Input = NonNullable<Action['inputs']>[string];
const types = ['decimal', 'integer', 'date', 'choice'];
const units = ['currency', 'rate', 'percent', 'number', 'years', 'months', 'days'];

function InputRow({ name, n, base, input, disabled, onChange }: {
  name: string; n: number; base: string; input: Input | undefined; disabled: boolean; onChange: (patch: Partial<Input>) => void;
}) {
  const pointer = `${base}/inputs/${name}`;
  const dType = useDiagnostics(pointer + '/type');
  const dUnit = useDiagnostics(pointer + '/unit');
  const dDefault = useDiagnostics(pointer + '/default');
  const dConvert = useDiagnostics(pointer + '/convert');
  const text = (key: 'label' | 'help' | 'default', props: object = {}) => <input aria-label={`${name} ${key} for action ${n}`}
    value={input?.[key] ?? ''} disabled={disabled} {...props} onChange={event => onChange({ [key]: event.target.value })} />;
  return <div className="inline-form">
    <code>{name}</code>
    {text('label')}{text('help')}{text('default', dDefault.props)}
    <select aria-label={`${name} type for action ${n}`} value={input?.type ?? ''} disabled={disabled} {...dType.props}
      onChange={event => onChange({ type: (event.target.value || undefined) as Input['type'] })}>
      <option value="">Default</option>{types.map(type => <option key={type} value={type}>{type}</option>)}
    </select>
    <select aria-label={`${name} unit for action ${n}`} value={input?.unit ?? ''} disabled={disabled} {...dUnit.props}
      onChange={event => onChange({ unit: (event.target.value || undefined) as Input['unit'] })}>
      <option value="">Default</option>{units.map(unit => <option key={unit} value={unit}>{unit}</option>)}
    </select>
    <select aria-label={`${name} convert for action ${n}`} value={input?.convert ?? ''} disabled={disabled} {...dConvert.props}
      onChange={event => onChange({ convert: (event.target.value || undefined) as Input['convert'] })}>
      <option value="">None</option><option value="percent">Percent</option>
    </select>
    <DiagnosticText pointer={pointer} deep />
  </div>;
}

export function ActionInputs({ action, n, base, disabled, onChange }: {
  action: Action; n: number; base: string; disabled: boolean; onChange: (patch: Partial<Action>) => void;
}) {
  const edit = (name: string, patch: Partial<Input>) => {
    const inputs = { ...(action.inputs ?? {}), [name]: { ...(action.inputs?.[name] ?? {}), ...patch } };
    // An input with nothing left is dropped, and so is an empty inputs object.
    const entry = Object.fromEntries(Object.entries(inputs[name]).filter(([, value]) => value !== undefined && value !== ''));
    if (Object.keys(entry).length) inputs[name] = entry; else delete inputs[name];
    onChange({ inputs: Object.keys(inputs).length ? inputs : undefined });
  };
  return <>{actionInputs[action.kind].map(name =>
    <InputRow key={name} name={name} n={n} base={base} input={action.inputs?.[name]} disabled={disabled} onChange={patch => edit(name, patch)} />)}</>;
}
