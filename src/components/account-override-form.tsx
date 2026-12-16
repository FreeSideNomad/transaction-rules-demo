import { useState } from 'react';
import type { AccountAction, AccountOverride, AccountTerms } from '../account-api';
import { AccountAddRuleFields, readAddRule } from './account-add-rule-fields';

type Options = AccountTerms['overrideOptions'];
type OverrideAction = Extract<AccountAction, { kind: 'override' }>;
const ruleKey = (rule: Options['rules'][number]) => rule.kind + ':' + rule.name;
export const overrideKindLabels = { Schedule: 'Schedule', ScheduledTransaction: 'Scheduled posting', Trigger: 'Trigger', Rate: 'Rate table' };

export type OverrideBuilder = (fields: FormData) => OverrideAction | undefined;

/** The override editor's fields. It renders inside an ActionDialog, which owns the buttons: `build` reads the
 * request the fields describe (undefined when they describe none), and `onChange` fires on every edit. */
export function AccountOverrideForm({ options, openedOn, effectiveDate, formId, formRef, build, onChange, onSubmit, initial }: {
  options: Options;
  openedOn: string;
  effectiveDate: string;
  formId: string;
  formRef: (node: HTMLFormElement | null) => void;
  /** Set on every render to a reader of the current fields. */
  build: { current: OverrideBuilder | null };
  onChange: () => void;
  onSubmit: () => void;
  /** Values to open with, keyed like the tour's override values: override_type, rule, rule_change, from, to, expression. */
  initial?: Record<string, string>;
}) {
  const [mode, setMode] = useState<'rate' | 'rule' | 'add'>(() => {
    const asked = initial?.override_type;
    if (asked === 'rate' || asked === 'rule' || asked === 'add') return asked;
    return options.rates.length ? 'rate' : options.rules.length ? 'rule' : 'add';
  });
  const [rateName, setRateName] = useState(options.rates[0]?.name ?? '');
  const [ruleName, setRuleName] = useState(() =>
    options.rules.some(item => ruleKey(item) === initial?.rule) ? initial!.rule : options.rules[0] && ruleKey(options.rules[0]));
  const [operation, setOperation] = useState<'suppress' | 'replace_amount'>(
    initial?.rule_change === 'replace_amount' ? 'replace_amount' : 'suppress');
  const rate = options.rates.find(item => item.name === rateName);
  const rule = options.rules.find(item => ruleKey(item) === ruleName);
  const [from, setFrom] = useState(initial?.from ?? effectiveDate);
  const selectedOperation = rule?.kind === 'Schedule' ? 'suppress' : operation;

  build.current = fields => {
    const value = (name: string) => String(fields.get(name) ?? '').trim();
    let change: AccountOverride;
    if (mode === 'add') {
      change = readAddRule(fields);
    } else if (mode === 'rate' && rate?.tiers?.length) {
      change = {
        type: 'rate', name: rate.name, tiers: rate.tiers.map((tier, index) => ({ ...tier, rate: value('rate-' + index) })),
      };
    } else if (mode === 'rule' && rule) {
      change = selectedOperation === 'replace_amount' && rule.kind !== 'Schedule'
        ? { type: 'replace_amount', kind: rule.kind, name: rule.name, amount_expression: value('expression') }
        : { type: 'suppress', kind: rule.kind, name: rule.name };
    } else return undefined;
    return { kind: 'override', from, to: value('to') || undefined, change };
  };

  // onChange, not onInput: re-rendering between the two would put a select back to its old value.
  return <form id={formId} ref={formRef} className="account-operation-form"
    onSubmit={event => { event.preventDefault(); onSubmit(); }} onChange={onChange}>
    <div className="field-grid">
      <label>Override type<select name="override_type" value={mode} onChange={event => setMode(event.target.value as typeof mode)}>
        {options.rates.length > 0 && <option value="rate">Replace rate table</option>}
        {options.rules.length > 0 && <option value="rule">Change posting rule</option>}
        <option value="add">Add rule</option>
      </select></label>
      {mode === 'rate' && <label>Rate table<select value={rateName} onChange={event => setRateName(event.target.value)}>
        {options.rates.map(item => <option key={item.name}>{item.name}</option>)}
      </select></label>}
      {mode === 'rule' && <label>Rule<select name="rule" value={ruleName} onChange={event => setRuleName(event.target.value)}>
        {options.rules.map(item => <option key={ruleKey(item)} value={ruleKey(item)}>{item.name} · {overrideKindLabels[item.kind]}</option>)}
      </select></label>}
      <label>Effective from<input name="from" type="date" value={from} min={openedOn} required onChange={event => setFrom(event.target.value)} /></label>
      <label>Ends before (optional)<input name="to" type="date" defaultValue={initial?.to} min={from || openedOn} /></label>
    </div>
    {mode === 'rate' && rate?.tiers?.length && <div className="table-scroll"><table key={rate.name}>
      <thead><tr><th>Tier from</th><th>Tier to</th><th>Replacement rate (decimal)</th></tr></thead>
      <tbody>{rate.tiers.map((tier, index) => <tr key={tier.from}>
        <td className="numeric">{tier.from}</td><td className="numeric">{tier.to}</td>
        <td><input name={'rate-' + index} aria-label={'Rate for tier ' + (index + 1)} defaultValue={tier.rate} inputMode="decimal" required /></td>
      </tr>)}</tbody>
    </table></div>}
    {mode === 'rule' && rule && <div className="field-grid">
      <label>Rule change<select name="rule_change" value={selectedOperation} onChange={event => setOperation(event.target.value as typeof operation)}>
        <option value="suppress">Suppress rule</option>
        {rule.kind !== 'Schedule' && <option value="replace_amount">Replace amount formula</option>}
      </select></label>
      {selectedOperation === 'replace_amount' && <label>Amount formula
        <input key={ruleName} name="expression" defaultValue={initial?.expression ?? rule.amountExpression} required />
      </label>}
    </div>}
    {mode === 'add' && <AccountAddRuleFields options={options} busy={false} onEdit={onChange} />}
  </form>;
}
