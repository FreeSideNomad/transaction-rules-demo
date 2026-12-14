import { useState, type FormEvent } from 'react';
import type { AccountAction, AccountOverride, AccountTerms } from '../account-api';
import { AccountAddRuleFields, readAddRule } from './account-add-rule-fields';
import { Button } from './ui/button';

type Options = AccountTerms['overrideOptions'];
type OverrideAction = Extract<AccountAction, { kind: 'override' }>;
const ruleKey = (rule: Options['rules'][number]) => rule.kind + ':' + rule.name;
export const ruleKindLabel = { Schedule: 'Schedule', ScheduledTransaction: 'Scheduled posting', Trigger: 'Trigger', Rate: 'Rate table' };

export function AccountOverrideForm({ options, openedOn, effectiveDate, busy, onEdit, onCancel, onPreview }: {
  options: Options;
  openedOn: string;
  effectiveDate: string;
  busy: boolean;
  onEdit: () => void;
  onCancel: () => void;
  onPreview: (action: OverrideAction) => void;
}) {
  const [mode, setMode] = useState<'rate' | 'rule' | 'add'>(options.rates.length ? 'rate' : options.rules.length ? 'rule' : 'add');
  const [rateName, setRateName] = useState(options.rates[0]?.name ?? '');
  const [ruleName, setRuleName] = useState(options.rules[0] && ruleKey(options.rules[0]));
  const [operation, setOperation] = useState<'suppress' | 'replace_amount'>('suppress');
  const rate = options.rates.find(item => item.name === rateName);
  const rule = options.rules.find(item => ruleKey(item) === ruleName);
  const [from, setFrom] = useState(effectiveDate);
  const selectedOperation = rule?.kind === 'Schedule' ? 'suppress' : operation;

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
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
    } else return;
    onPreview({ kind: 'override', from, to: value('to') || undefined, change });
  }

  // onChange, not onInput: re-rendering between the two would put a select back to its old value.
  return <form className="panel-body account-operation-form" onSubmit={submit} onChange={onEdit}>
    <div className="field-grid">
      <label>Override type<select disabled={busy} value={mode} onChange={event => setMode(event.target.value as typeof mode)}>
        {options.rates.length > 0 && <option value="rate">Replace rate table</option>}
        {options.rules.length > 0 && <option value="rule">Change posting rule</option>}
        <option value="add">Add rule</option>
      </select></label>
      {mode === 'rate' && <label>Rate table<select disabled={busy} value={rateName} onChange={event => setRateName(event.target.value)}>
        {options.rates.map(item => <option key={item.name}>{item.name}</option>)}
      </select></label>}
      {mode === 'rule' && <label>Rule<select disabled={busy} value={ruleName} onChange={event => setRuleName(event.target.value)}>
        {options.rules.map(item => <option key={ruleKey(item)} value={ruleKey(item)}>{item.name} · {ruleKindLabel[item.kind]}</option>)}
      </select></label>}
      <label>Effective from<input type="date" value={from} min={openedOn} disabled={busy} required onChange={event => setFrom(event.target.value)} /></label>
      <label>Ends before (optional)<input name="to" type="date" min={from || openedOn} disabled={busy} /></label>
    </div>
    {mode === 'rate' && rate?.tiers?.length && <div className="table-scroll"><table key={rate.name}>
      <thead><tr><th>Tier from</th><th>Tier to</th><th>Replacement rate (decimal)</th></tr></thead>
      <tbody>{rate.tiers.map((tier, index) => <tr key={tier.from}>
        <td className="numeric">{tier.from}</td><td className="numeric">{tier.to}</td>
        <td><input name={'rate-' + index} aria-label={'Rate for tier ' + (index + 1)} defaultValue={tier.rate} inputMode="decimal" required disabled={busy} /></td>
      </tr>)}</tbody>
    </table></div>}
    {mode === 'rule' && rule && <div className="field-grid">
      <label>Rule change<select disabled={busy} value={selectedOperation} onChange={event => setOperation(event.target.value as typeof operation)}>
        <option value="suppress">Suppress rule</option>
        {rule.kind !== 'Schedule' && <option value="replace_amount">Replace amount formula</option>}
      </select></label>
      {selectedOperation === 'replace_amount' && <label>Amount formula
        <input key={ruleName} name="expression" defaultValue={rule.amountExpression} required disabled={busy} />
      </label>}
    </div>}
    {mode === 'add' && <AccountAddRuleFields options={options} busy={busy} onEdit={onEdit} />}
    <div className="actions">
      <Button type="submit" disabled={busy || (mode === 'rate' ? !rate?.tiers?.length : mode === 'rule' && !rule)}>Preview override</Button>
      <Button type="button" variant="outline" disabled={busy} onClick={onCancel}>Cancel</Button>
    </div>
  </form>;
}
