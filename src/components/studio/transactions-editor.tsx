import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';
import type { Configuration, Op, Rule, Timing, TransactionType } from '../../lib/configuration-doc';
import { addItem, removeItem, setRules, setValidations, updateItem, type ListKey } from '../../lib/configuration-edit';
import { moveItem } from '../../lib/presentation-edit';
import type { AccountApi, ExpressionVocabulary } from '../../account-api';
import { Button } from '../ui/button';
import { ExpressionEditor } from './expression-editor';
import { DiagnosticText, useDiagnostics } from './diagnostics-context';
import { NameCell, type Renamed } from './names-editor';
import type { Presentation } from '../../lib/presentation-doc';

type Change = (next: Configuration) => void;
interface Renaming { document: Presentation | undefined; onRename: (next: Renamed) => string | void }
interface Expressions { api: AccountApi; vocabulary?: ExpressionVocabulary; vocabularyFailure?: string }
const OPS: Op[] = ['Credit', 'Debit', 'Set'];
export const TIMINGS: { value: Timing; label: string }[] = [{ value: 'StartOfDay', label: 'Start of day' }, { value: 'EndOfDay', label: 'End of day' }];
type Kind = 'external' | 'frozen' | 'internal';
const kindOf = (t: TransactionType): Kind => t.frozen ? 'frozen' : t.internal ? 'internal' : 'external';

/** A select that keeps a value that is no longer among the options, so nothing is silently rewritten. */
export function Choice({ label, value, options, onChange, disabled, props }: {
  label: string; value: string; options: { value: string; label?: string }[]; onChange: (value: string) => void; disabled: boolean; props?: object;
}) {
  const all = options.some(option => option.value === value) ? options : [{ value }, ...options];
  return <select aria-label={label} value={value} disabled={disabled} {...props} onChange={event => onChange(event.target.value)}>
    {all.map(option => <option key={option.value} value={option.value}>{option.label ?? option.value}</option>)}
  </select>;
}

function RuleRow({ c, index, rule, at, count, onChange, disabled }: {
  c: Configuration; index: number; rule: [Op, string]; at: number; count: number; onChange: Change; disabled: boolean;
}) {
  const name = c.transaction_types[index].name;
  const rules = c.transaction_types[index].rules;
  const base = `/configuration/transaction_types/${index}/rules/${at}`;
  const dPos = useDiagnostics(base + '/1');
  const patch = (next: [Op, string]) => onChange(setRules(c, index, rules.map((r, i) => i === at ? next : r)));
  return <tr>
    <td><Choice label={`Rule ${at + 1} op of ${name}`} value={rule[0]} options={OPS.map(value => ({ value }))} disabled={disabled}
      onChange={value => patch([value as Op, rule[1]])} /></td>
    <td><Choice label={`Rule ${at + 1} position of ${name}`} value={rule[1]} options={c.positions.map(value => ({ value }))} disabled={disabled}
      props={dPos.props} onChange={value => patch([rule[0], value])} /><DiagnosticText pointer={base + '/1'} /></td>
    <td className="row-actions">
      <Button type="button" variant="ghost" size="icon-xs" aria-label={`Move rule ${at + 1} of ${name} up`} disabled={disabled || at === 0}
        onClick={() => onChange(setRules(c, index, moveItem(rules, at, -1)))}><ArrowUp /></Button>
      <Button type="button" variant="ghost" size="icon-xs" aria-label={`Move rule ${at + 1} of ${name} down`} disabled={disabled || at === count - 1}
        onClick={() => onChange(setRules(c, index, moveItem(rules, at, 1)))}><ArrowDown /></Button>
      <Button type="button" variant="ghost" size="icon-xs" aria-label={`Remove rule ${at + 1} of ${name}`} disabled={disabled}
        onClick={() => onChange(setRules(c, index, rules.filter((_, i) => i !== at)))}><Trash2 /></Button>
    </td>
  </tr>;
}

function ValidationRow({ c, index, rule, at, onChange, disabled, api, vocabulary, vocabularyFailure }: Expressions & {
  c: Configuration; index: number; rule: Rule; at: number; onChange: Change; disabled: boolean;
}) {
  const type = c.transaction_types[index];
  const base = `/configuration/transaction_types/${index}/validations/${at}`;
  const dName = useDiagnostics(base + '/name');
  const dReason = useDiagnostics(base + '/reason');
  const list = type.validations ?? [];
  const patch = (change: Partial<Rule>) => onChange(setValidations(c, index, list.map((r, i) => i === at ? { ...r, ...change } : r)));
  return <tr>
    <td><input aria-label={`Validation ${at + 1} name of ${type.name}`} value={rule.name} disabled={disabled} {...dName.props}
      onChange={event => patch({ name: event.target.value })} /><DiagnosticText pointer={base + '/name'} /></td>
    <td><input aria-label={`Validation ${at + 1} reason of ${type.name}`} value={rule.reason} disabled={disabled} {...dReason.props}
      onChange={event => patch({ reason: event.target.value })} /><DiagnosticText pointer={base + '/reason'} /></td>
    <td><ExpressionEditor label={`Validation ${at + 1} expression of ${type.name}`} value={rule.expression} disabled={disabled}
      place="validation" pointer={base + '/expression'} configuration={c} api={api} vocabulary={vocabulary} vocabularyFailure={vocabularyFailure}
      onChange={expression => patch({ expression })} /></td>
    <td className="row-actions">
      <Button type="button" variant="ghost" size="icon-xs" aria-label={`Remove validation ${at + 1} of ${type.name}`} disabled={disabled}
        onClick={() => onChange(setValidations(c, index, list.filter((_, i) => i !== at)))}><Trash2 /></Button>
    </td>
  </tr>;
}

function TypeBlock({ c, index, onChange, disabled, document, onRename, api, vocabulary, vocabularyFailure }: Expressions & Renaming & { c: Configuration; index: number; onChange: Change; disabled: boolean }) {
  const type = c.transaction_types[index];
  const base = `/configuration/transaction_types/${index}`;
  const validations = type.validations ?? [];
  const patch = (change: Partial<TransactionType>) => onChange(updateItem(c, 'transaction_types', index, change));
  const setKind = (kind: Kind) => patch({ frozen: kind === 'frozen' ? true : undefined, internal: kind === 'internal' ? true : undefined });
  return <fieldset className="panel-body" aria-label={`Transaction type ${type.name}`}>
    <div className="names-row">
      <NameCell kind="transaction_type" noun="transaction type" name={type.name} pointer={base + '/name'} c={c} document={document} disabled={disabled} onRename={onRename} />
    </div>
    <div className="table-scroll"><table aria-label={`Rules of ${type.name}`}>
      <thead><tr><th>Op</th><th>Position</th><th><span className="sr-only">Actions</span></th></tr></thead>
      <tbody>{type.rules.map((rule, at) => <RuleRow key={at} c={c} index={index} rule={rule} at={at}
        count={type.rules.length} onChange={onChange} disabled={disabled} />)}</tbody>
    </table></div>
    <DiagnosticText pointer={base + '/rules'} />
    <Button type="button" variant="outline" size="sm" disabled={disabled} aria-label={`Add rule to ${type.name}`}
      onClick={() => onChange(setRules(c, index, [...type.rules, ['Credit', c.positions[0] ?? '']]))}><Plus />Add rule</Button>
    <span><input type="checkbox" checked={Boolean(type.maximum_precision)} disabled={disabled} aria-label={`Full precision for ${type.name}`}
      onChange={event => patch({ maximum_precision: event.target.checked })} /> Full precision</span>
    <span>Kind <select aria-label={`Kind of ${type.name}`} value={kindOf(type)} disabled={disabled} onChange={event => setKind(event.target.value as Kind)}>
      <option value="external">External</option><option value="frozen">Frozen</option><option value="internal">Internal</option>
    </select></span>
    <h4>Validations</h4>
    {validations.length > 0 && <div className="table-scroll"><table aria-label={`Validations of ${type.name}`}>
      <thead><tr><th>Name</th><th>Reason</th><th>Expression</th><th><span className="sr-only">Actions</span></th></tr></thead>
      <tbody>{validations.map((rule, at) => <ValidationRow key={at} c={c} index={index} rule={rule} at={at}
        onChange={onChange} disabled={disabled} api={api} vocabulary={vocabulary} vocabularyFailure={vocabularyFailure} />)}</tbody>
    </table></div>}
    <Button type="button" variant="outline" size="sm" disabled={disabled} aria-label={`Add validation to ${type.name}`}
      onClick={() => onChange(setValidations(c, index, [...validations, { name: 'validation' + (validations.length + 1), reason: '', expression: 'true' }]))}>
      <Plus />Add validation</Button>
    <div className="actions"><Button type="button" variant="outline" size="sm" disabled={disabled}
      onClick={() => onChange(removeItem(c, 'transaction_types', index))}><Trash2 />Remove transaction type {type.name}</Button></div>
  </fieldset>;
}

function ScheduledRow({ c, index, onChange, disabled, document, onRename, api, vocabulary, vocabularyFailure }: Expressions & Renaming & { c: Configuration; index: number; onChange: Change; disabled: boolean }) {
  const item = c.scheduled_transactions[index];
  const base = `/configuration/scheduled_transactions/${index}`;
  const patch = (change: Partial<typeof item>) => onChange(updateItem(c, 'scheduled_transactions', index, change));
  const types = c.transaction_types.map(t => ({ value: t.name }));
  return <tr>
    <td><NameCell kind="scheduled_transaction" noun="scheduled transaction" name={item.name} pointer={base + '/name'} c={c} document={document} disabled={disabled} onRename={onRename} /></td>
    <td><Choice label={`Schedule of ${item.name}`} value={item.schedule} options={c.schedule_types.map(s => ({ value: s.name }))} disabled={disabled}
      onChange={value => patch({ schedule: value })} /><DiagnosticText pointer={base + '/schedule'} /></td>
    <td><Choice label={`Timing of ${item.name}`} value={item.timing} options={TIMINGS} disabled={disabled}
      onChange={value => patch({ timing: value as Timing })} /></td>
    <td><Choice label={`Transaction type of ${item.name}`} value={item.transaction_type} options={types} disabled={disabled}
      onChange={value => patch({ transaction_type: value })} /><DiagnosticText pointer={base + '/transaction_type'} /></td>
    <td><ExpressionEditor label={`Amount of ${item.name}`} value={item.amount_expression} disabled={disabled}
      place="scheduled_amount" pointer={base + '/amount_expression'} configuration={c} api={api} vocabulary={vocabulary} vocabularyFailure={vocabularyFailure}
      onChange={amount_expression => patch({ amount_expression })} /></td>
    <td className="row-actions"><Button type="button" variant="ghost" size="icon-xs" aria-label={`Remove scheduled transaction ${item.name}`} disabled={disabled}
      onClick={() => onChange(removeItem(c, 'scheduled_transactions', index))}><Trash2 /></Button></td>
  </tr>;
}

function TriggeredRow({ c, index, onChange, disabled, document, onRename, api, vocabulary, vocabularyFailure }: Expressions & Renaming & { c: Configuration; index: number; onChange: Change; disabled: boolean }) {
  const item = c.triggered_transactions[index];
  const base = `/configuration/triggered_transactions/${index}`;
  const patch = (change: Partial<typeof item>) => onChange(updateItem(c, 'triggered_transactions', index, change));
  const types = c.transaction_types.map(t => ({ value: t.name }));
  return <tr>
    <td><NameCell kind="triggered_transaction" noun="triggered transaction" name={item.name} pointer={base + '/name'} c={c} document={document} disabled={disabled} onRename={onRename} /></td>
    <td><Choice label={`When of ${item.name}`} value={item.trigger} options={types} disabled={disabled}
      onChange={value => patch({ trigger: value })} /><DiagnosticText pointer={base + '/trigger'} /></td>
    <td><Choice label={`Posts of ${item.name}`} value={item.generated} options={types} disabled={disabled}
      onChange={value => patch({ generated: value })} /><DiagnosticText pointer={base + '/generated'} /></td>
    <td><ExpressionEditor label={`Amount of triggered transaction ${item.name}`} value={item.amount_expression} disabled={disabled}
      place="triggered_amount" pointer={base + '/amount_expression'} configuration={c} api={api} vocabulary={vocabulary} vocabularyFailure={vocabularyFailure}
      onChange={amount_expression => patch({ amount_expression })} /></td>
    <td className="row-actions"><Button type="button" variant="ghost" size="icon-xs" aria-label={`Remove triggered transaction ${item.name}`} disabled={disabled}
      onClick={() => onChange(removeItem(c, 'triggered_transactions', index))}><Trash2 /></Button></td>
  </tr>;
}

export function TransactionsEditor({ configuration: c, onChange, busy, document, onRename, api, vocabulary, vocabularyFailure }: Expressions & Renaming & { configuration: Configuration; onChange: Change; busy: boolean }) {
  const add = (key: ListKey) => onChange(addItem(c, key));
  return <div className="transactions-editor">
    <fieldset className="panel-body"><legend>Transaction types</legend>
      {c.transaction_types.map((type, index) => <TypeBlock key={index} c={c} index={index} onChange={onChange} disabled={busy} document={document} onRename={onRename} api={api} vocabulary={vocabulary} vocabularyFailure={vocabularyFailure} />)}
      <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => add('transaction_types')}><Plus />Add transaction type</Button>
    </fieldset>
    <fieldset className="panel-body"><legend>Scheduled transactions</legend>
      {c.scheduled_transactions.length > 0 && <div className="table-scroll"><table className="compact-table" aria-label="Scheduled transactions">
        <thead><tr><th>Name</th><th>Schedule</th><th>Timing</th><th>Transaction type</th><th>Amount</th><th><span className="sr-only">Actions</span></th></tr></thead>
        <tbody>{c.scheduled_transactions.map((item, index) => <ScheduledRow key={index} c={c} index={index} onChange={onChange} disabled={busy} document={document} onRename={onRename} api={api} vocabulary={vocabulary} vocabularyFailure={vocabularyFailure} />)}</tbody>
      </table></div>}
      <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => add('scheduled_transactions')}><Plus />Add scheduled transaction</Button>
    </fieldset>
    <fieldset className="panel-body"><legend>Triggered transactions</legend>
      {c.triggered_transactions.length > 0 && <div className="table-scroll"><table className="compact-table" aria-label="Triggered transactions">
        <thead><tr><th>Name</th><th>When</th><th>Posts</th><th>Amount</th><th><span className="sr-only">Actions</span></th></tr></thead>
        <tbody>{c.triggered_transactions.map((item, index) => <TriggeredRow key={index} c={c} index={index} onChange={onChange} disabled={busy} document={document} onRename={onRename} api={api} vocabulary={vocabulary} vocabularyFailure={vocabularyFailure} />)}</tbody>
      </table></div>}
      <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => add('triggered_transactions')}><Plus />Add triggered transaction</Button>
    </fieldset>
  </div>;
}
