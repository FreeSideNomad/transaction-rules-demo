import type { AccountAction, AccountMode, AccountTypeDisplay } from '../account-api';
import { addDays } from '../lib/action-summary';
import { fromPercent } from '../lib/presentation';

type DisplayAction = AccountTypeDisplay['actions'][number];
type Defaults = { business_date?: string; opened_on: string; as_of?: string };

export function actionsFor(display: AccountTypeDisplay, mode: AccountMode, placement: 'header' | 'terms'): DisplayAction[] {
  return display.actions.filter(action => action.modes.includes(mode) && action.placement === placement);
}

type Input = { name: string; label: string; type: 'decimal' | 'date'; default?: keyof Defaults };

// The inputs of each kind of action, in form order, with what an action leaves unsaid.
const kindInputs: Record<DisplayAction['kind'], Input[]> = {
  post: [
    { name: 'amount', label: 'Amount', type: 'decimal' },
    { name: 'value_date', label: 'Value date', type: 'date', default: 'business_date' },
  ],
  property: [
    { name: 'value', label: 'Value', type: 'decimal' },
    { name: 'from', label: 'Effective from', type: 'date', default: 'as_of' },
  ],
  date: [
    { name: 'value', label: 'New date', type: 'date' },
    { name: 'from', label: 'Effective from', type: 'date', default: 'as_of' },
  ],
  advance: [{ name: 'to', label: 'Target business date', type: 'date' }],
  forecast: [{ name: 'to', label: 'Forecast through', type: 'date' }],
  solve: [{ name: 'from', label: 'Solve from', type: 'date', default: 'opened_on' }],
  override: [],
};

function initialValue(action: DisplayAction, input: Input, fallback: string | undefined, defaults: Defaults): string | undefined {
  if (action.kind === 'solve' && input.name === 'from' && defaults.business_date) return defaults.business_date;
  if (fallback === 'business_date' || fallback === 'opened_on' || fallback === 'as_of') return defaults[fallback];
  return fallback;
}

function ActionInput({ action, input, defaults, currency, busy, initial }: {
  action: DisplayAction; input: Input; defaults: Defaults; currency: string; busy: boolean; initial?: Record<string, string>;
}) {
  const authored = action.inputs[input.name];
  const type = authored?.type ?? input.type;
  const label = authored?.label ?? input.label;
  const fallback = authored?.default ?? input.default;
  const unit = authored?.unit === 'currency' ? currency : authored?.unit === 'percent' ? '%'
    : authored?.unit === 'number' || authored?.unit === 'rate' ? undefined : authored?.unit;
  const id = 'action-' + input.name;
  const describedBy = [unit && id + '-unit', authored?.help && id + '-help'].filter(Boolean).join(' ');
  const control = <input id={id} name={input.name} type={type === 'date' ? 'date' : 'text'}
    inputMode={type === 'decimal' ? 'decimal' : type === 'integer' ? 'numeric' : undefined}
    className={authored?.unit === 'currency' || input.name === 'amount' ? 'numeric-input' : undefined}
    required disabled={busy} aria-describedby={describedBy || undefined}
    defaultValue={initial?.[input.name] ?? initialValue(action, input, fallback, defaults)}
    min={action.kind === 'solve' && input.name === 'from' ? defaults.business_date
      // The engine refuses a forecast of a live account that ends on or before its business date.
      : action.kind === 'forecast' && input.name === 'to' && defaults.business_date ? addDays(defaults.business_date, 1) : undefined}
    max={action.kind === 'post' && input.name === 'value_date' ? defaults.business_date : undefined} />;
  if (!describedBy) return <label>{label}{control}</label>;
  return <div className="field">
    <label htmlFor={id}>{label}</label>
    <div className="field-input">{control}{unit && <span id={id + '-unit'} className="field-unit">{unit}</span>}</div>
    {authored?.help && <small id={id + '-help'} className="hint">{authored.help}</small>}
  </div>;
}

/** The fields of an action, for the field grid of its form. A type or property the action fixes is not asked. */
export function ActionFields({ action, display, defaults, currency, busy, initial }: {
  action: DisplayAction; display: AccountTypeDisplay; defaults: Defaults; currency: string; busy: boolean;
  /** Values to start with, by input name; each wins over the input's default. */
  initial?: Record<string, string>;
}) {
  return <>
    {action.kind === 'post' && !action.transaction_type && <label>Transaction type<select name="type" disabled={busy} defaultValue={initial?.type}>
      {display.transaction_types.filter(type => type.external).map(type => <option key={type.name} value={type.name}>{type.label}</option>)}
    </select></label>}
    {action.kind === 'property' && !action.property && <label>Property<select name="property" disabled={busy} defaultValue={initial?.property}>
      {display.properties.map(property => <option key={property.name} value={property.name}>{property.label}</option>)}
    </select></label>}
    {action.kind === 'date' && !action.date && <label>Date<select name="date" disabled={busy} defaultValue={initial?.date}>
      {display.dates.map(date => <option key={date.name} value={date.name}>{date.label}</option>)}
    </select></label>}
    {kindInputs[action.kind].map(input => <ActionInput key={input.name} action={action} input={input}
      defaults={defaults} currency={currency} busy={busy} initial={initial} />)}
  </>;
}

/** The request for a submitted action form. The fixed instalments of a solve are the caller's to add. */
export function buildAction(action: DisplayAction, form: FormData): AccountAction {
  const read = (name: string) => {
    const value = String(form.get(name) ?? '').trim();
    if (action.inputs[name]?.convert !== 'percent') return value;
    const fraction = fromPercent(value);
    if (fraction === undefined) {
      const input = kindInputs[action.kind].find(candidate => candidate.name === name);
      throw new Error((action.inputs[name]?.label ?? input?.label ?? name) + ' must be a number, for example 1.25.');
    }
    return fraction;
  };
  switch (action.kind) {
    case 'post':
      return { kind: 'post', transaction_type: action.transaction_type ?? read('type'), amount: read('amount'), value_date: read('value_date') };
    case 'property':
      return { kind: 'property', name: action.property ?? read('property'), from: read('from'), value: read('value') };
    case 'date':
      return { kind: 'date', name: action.date ?? read('date'), from: read('from'), value: read('value') };
    case 'solve':
      return { kind: 'solve', from: read('from'), fixed: {}, adjust_final: form.has('adjust-final') };
    case 'advance':
    case 'forecast':
      return { kind: action.kind, to: read('to') };
    case 'override':
      throw new Error('An account override has its own form.');
  }
}
