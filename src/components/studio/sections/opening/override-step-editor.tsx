import { useRef } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { displayModelName } from '../../../../lib/model-name';
import {
  editableChangeTypes, replaceKinds, setTierRate, suppressKinds, switchChange, tierRateSource,
  type ChangeType, type OverrideChange, type OverrideNames, type TierRow,
} from '../../../../lib/override-template';
import type { Field } from '../../../../lib/presentation-doc';
import { Button } from '../../../ui/button';
import { DiagnosticText } from '../../diagnostics-context';
import { SourcePicker } from './source-picker';

interface Props {
  change: OverrideChange; onChange: (next: OverrideChange) => void; names: OverrideNames;
  fields: Field[]; pointer: string; step: number; disabled: boolean;
}

// A choice from the Account Type's names. A value the draft no longer has stays selectable, so it is not silently replaced.
function NameSelect({ label, value, options, onPick, disabled, empty }: {
  label: string; value: string; options: string[]; onPick: (value: string) => void; disabled: boolean; empty: string;
}) {
  value = value ?? '';
  const shown = value && !options.includes(value) ? [...options, value] : options;
  return <select aria-label={label} value={value} disabled={disabled} onChange={event => onPick(event.target.value)}>
    {(value === '' || shown.length === 0) && <option value="">{empty}</option>}
    {shown.map(name => <option key={name} value={name}>{displayModelName(name)}</option>)}
  </select>;
}

function RuleSelect({ label, kind, name, kinds, names, onPick, disabled }: {
  label: string; kind: string; name: string; kinds: readonly string[]; names: OverrideNames; onPick: (kind: string, name: string) => void; disabled: boolean;
}) {
  const options = names.rules.filter(rule => kinds.includes(rule.kind));
  const current = `${kind}:${name ?? ''}`;
  const known = options.some(rule => `${rule.kind}:${rule.name}` === current);
  return <select aria-label={label} value={current} disabled={disabled}
    onChange={event => { const [k, ...rest] = event.target.value.split(':'); onPick(k, rest.join(':')); }}>
    {!known && <option value={current}>{name ? `${displayModelName(name)} (${kind})` : 'Choose a rule'}</option>}
    {options.map(rule => <option key={`${rule.kind}:${rule.name}`} value={`${rule.kind}:${rule.name}`}>{displayModelName(rule.name)} ({rule.kind})</option>)}
  </select>;
}

function TierTable({ tiers, onChange, fields, pointer, step, disabled }: {
  tiers: TierRow[]; onChange: (next: TierRow[]) => void; fields: Field[]; pointer: string; step: number; disabled: boolean;
}) {
  // Stable keys, so a picker's local state stays with its tier.
  const keys = useRef<number[]>([]);
  const counter = useRef(0);
  while (keys.current.length < tiers.length) keys.current.push(++counter.current);
  keys.current.length = tiers.length;
  const edit = (index: number, next: TierRow) => onChange(tiers.map((tier, i) => i === index ? next : tier));
  return <>
    <div className="table-scroll"><table aria-label={`Rate tiers for step ${step}`}>
      <thead><tr><th>Tier from</th><th>Tier to</th><th>Rate</th><th><span className="sr-only">Actions</span></th></tr></thead>
      <tbody>{tiers.map((tier, index) => {
        const t = index + 1;
        return <tr key={keys.current[index]}>
          <td><input className="numeric-input" inputMode="decimal" aria-label={`Start of tier ${t} for step ${step}`} value={tier.from ?? ''} disabled={disabled}
            onChange={event => edit(index, { ...tier, from: event.target.value })} /></td>
          <td><input className="numeric-input" inputMode="decimal" aria-label={`End of tier ${t} for step ${step}`} value={tier.to ?? ''} disabled={disabled}
            onChange={event => edit(index, { ...tier, to: event.target.value })} /></td>
          <td><SourcePicker want="decimal" fields={fields} disabled={disabled} label={`Rate for tier ${t} of step ${step}`}
            pointer={`${pointer}/tiers/${index}/rate`} value={tierRateSource(tier)}
            onChange={next => next && edit(index, setTierRate(tier, next))} /></td>
          <td><Button type="button" variant="ghost" size="icon-xs" aria-label={`Remove tier ${t} of step ${step}`} disabled={disabled || tiers.length === 1}
            onClick={() => { keys.current.splice(index, 1); onChange(tiers.filter((_, i) => i !== index)); }}><Trash2 /></Button></td>
        </tr>;
      })}</tbody>
    </table></div>
    <div className="actions"><Button type="button" variant="outline" size="sm" disabled={disabled} aria-label={`Add tier for step ${step}`}
      onClick={() => { keys.current.push(++counter.current); onChange([...tiers, { from: tiers.at(-1)?.to ?? '0', to: '', rate: '0' }]); }}><Plus /> Add tier</Button></div>
  </>;
}

export function OverrideStepEditor({ change, onChange, names, fields, pointer, step, disabled }: Props) {
  const n = step;
  const text = (label: string, value: string, set: (next: string) => void) => (
    <label>{label} <input aria-label={`${label} for step ${n}`} value={value ?? ''} disabled={disabled} onChange={event => set(event.target.value)} /></label>);
  const typeSelect = (label: string, value: string, set: (next: string) => void) => (
    <label>{label} <NameSelect label={`${label} for step ${n}`} value={value} options={names.transactionTypes} onPick={set} disabled={disabled}
      empty="Choose a transaction type" /></label>);

  const body = (() => {
    switch (change.type) {
      case 'rate': return <>
        <label>Rate table <NameSelect label={`Rate table for step ${n}`} value={change.name} options={names.rates} disabled={disabled}
          onPick={name => onChange({ ...change, name })} empty="Choose a rate table" /></label>
        <TierTable tiers={change.tiers} onChange={tiers => onChange({ ...change, tiers })} fields={fields} pointer={pointer} step={n} disabled={disabled} />
      </>;
      case 'add_rate': return <>
        {text('Rate table name', change.name, name => onChange({ ...change, name }))}
        <TierTable tiers={change.tiers} onChange={tiers => onChange({ ...change, tiers })} fields={fields} pointer={pointer} step={n} disabled={disabled} />
      </>;
      case 'add_scheduled_transaction':
        if (change.new_schedule) return <p className="hint">This override adds a schedule; edit it in the JSON tab.</p>;
        return <div className="inline-form">
          {text('Posting name', change.name, name => onChange({ ...change, name }))}
          <label>Schedule <NameSelect label={`Schedule for step ${n}`} value={change.schedule ?? ''} options={names.schedules} disabled={disabled}
            onPick={schedule => onChange({ ...change, schedule })} empty="Choose a schedule" /></label>
          <label>Posting time <select aria-label={`Posting time for step ${n}`} value={change.timing} disabled={disabled}
            onChange={event => onChange({ ...change, timing: event.target.value as typeof change.timing })}>
            <option value="StartOfDay">Start of day</option><option value="EndOfDay">End of day</option>
          </select></label>
          {typeSelect('Transaction type', change.transaction_type, transaction_type => onChange({ ...change, transaction_type }))}
          {text('Amount formula', change.amount_expression, amount_expression => onChange({ ...change, amount_expression }))}
        </div>;
      case 'suppress': return <label>Rule <RuleSelect label={`Rule for step ${n}`} kind={change.kind} name={change.name} kinds={suppressKinds} names={names}
        disabled={disabled} onPick={(kind, name) => onChange({ ...change, kind: kind as typeof change.kind, name })} /></label>;
      case 'replace_amount': return <div className="inline-form">
        <label>Rule <RuleSelect label={`Rule for step ${n}`} kind={change.kind} name={change.name} kinds={replaceKinds} names={names}
          disabled={disabled} onPick={(kind, name) => onChange({ ...change, kind: kind as typeof change.kind, name })} /></label>
        {text('Amount formula', change.amount_expression, amount_expression => onChange({ ...change, amount_expression }))}
      </div>;
      case 'add_trigger': return <div className="inline-form">
        {text('Trigger name', change.name, name => onChange({ ...change, name }))}
        {typeSelect('Triggered by', change.trigger, trigger => onChange({ ...change, trigger }))}
        {typeSelect('Generates', change.generated, generated => onChange({ ...change, generated }))}
        {text('Amount formula', change.amount_expression, amount_expression => onChange({ ...change, amount_expression }))}
      </div>;
      case 'add_schedule': return <p className="hint">This override adds a schedule; edit it in the JSON tab.</p>;
    }
  })();

  return <div className="override-change">
    {change.type === 'add_schedule' || (change.type === 'add_scheduled_transaction' && change.new_schedule) ? null : <label>Change <select aria-label={`Change type for step ${n}`} value={change.type} disabled={disabled}
      onChange={event => onChange(switchChange(change, event.target.value as ChangeType, names))}>
      {editableChangeTypes.map(item => <option key={item.type} value={item.type}>{item.label}</option>)}
    </select></label>}
    {body}
    <DiagnosticText pointer={pointer} />
  </div>;
}
