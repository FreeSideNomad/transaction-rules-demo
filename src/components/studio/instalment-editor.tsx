import { Plus, Trash2 } from 'lucide-react';
import type { Configuration, Instalment, Rule, Timing } from '../../lib/configuration-doc';
import { setConstraints, setInstalment } from '../../lib/configuration-edit';
import type { AccountApi, ExpressionVocabulary } from '../../account-api';
import { Button } from '../ui/button';
import { ExpressionEditor } from './expression-editor';
import { DiagnosticText, useDiagnostics } from './diagnostics-context';
import { Choice, TIMINGS } from './configuration-controls';
import type { VocabularyFailure } from './hooks/use-vocabulary';

interface Expressions { api: AccountApi; vocabulary?: ExpressionVocabulary; vocabularyFailure?: VocabularyFailure }
type Change = (next: Configuration) => void;

function InstalmentSection({ c, disabled, onChange }: { c: Configuration; disabled: boolean; onChange: Change }) {
  const instalment = c.instalment ?? null;
  const names = (list: string[]) => list.map(value => ({ value }));
  const patch = (change: Partial<Instalment>) => instalment && onChange(setInstalment(c, { ...instalment, ...change }));
  const field = (label: string, member: keyof Instalment, options: { value: string }[]) => instalment &&
    <label className="note-field">{label}
      <Choice label={label} value={instalment[member]} options={options} disabled={disabled} onChange={value => patch({ [member]: value })} />
      <DiagnosticText pointer={`/configuration/instalment/${member}`} /></label>;
  return <section aria-label="Instalment" className="names-section">
    <h3>Instalment</h3>
    <label className="inline-field">
      <input type="checkbox" checked={instalment !== null} disabled={disabled}
        onChange={event => onChange(setInstalment(c, event.target.checked ? {
          timing: 'StartOfDay', schedule: c.schedule_types[0]?.name ?? '', transaction_type: c.transaction_types[0]?.name ?? '',
          solve_for_zero_position: c.positions[0] ?? '', solve_for_date: c.dates[0] ?? '',
        } : null))} />Solve an instalment</label>
    {field('Schedule', 'schedule', names(c.schedule_types.map(s => s.name)))}
    {field('Transaction type', 'transaction_type', names(c.transaction_types.map(t => t.name)))}
    {field('Position to bring to zero', 'solve_for_zero_position', names(c.positions))}
    {field('Date to reach zero on', 'solve_for_date', names(c.dates))}
    {instalment && <label className="note-field">Timing
      <Choice label="Timing" value={instalment.timing} options={TIMINGS} disabled={disabled} onChange={value => patch({ timing: value as Timing })} /></label>}
  </section>;
}

function ConstraintRow({ c, at, disabled, onChange, api, vocabulary, vocabularyFailure }: Expressions & {
  c: Configuration; at: number; disabled: boolean; onChange: Change;
}) {
  const list = c.constraints ?? [];
  const rule = list[at];
  const base = `/configuration/constraints/${at}`;
  const dName = useDiagnostics(base + '/name');
  const dReason = useDiagnostics(base + '/reason');
  const patch = (change: Partial<Rule>) => onChange(setConstraints(c, list.map((r, i) => i === at ? { ...r, ...change } : r)));
  return <tr>
    <td><input aria-label={`Name of constraint ${at + 1}`} value={rule.name} disabled={disabled} {...dName.props}
      onChange={event => patch({ name: event.target.value })} /><DiagnosticText pointer={base + '/name'} /></td>
    <td><ExpressionEditor label={`Expression of constraint ${at + 1}`} value={rule.expression} disabled={disabled}
      place="constraint" pointer={base + '/expression'} configuration={c} api={api} vocabulary={vocabulary} vocabularyFailure={vocabularyFailure}
      onChange={expression => patch({ expression })} /></td>
    <td><input aria-label={`Reason of constraint ${at + 1}`} value={rule.reason} disabled={disabled} {...dReason.props}
      onChange={event => patch({ reason: event.target.value })} /><DiagnosticText pointer={base + '/reason'} /></td>
    <td className="row-actions"><Button type="button" variant="ghost" size="icon-xs" aria-label={`Remove constraint ${at + 1}`} disabled={disabled}
      onClick={() => onChange(setConstraints(c, list.filter((_, i) => i !== at)))}><Trash2 /></Button></td>
  </tr>;
}

export function InstalmentEditor({ configuration: c, busy, onChange, api, vocabulary, vocabularyFailure }: Expressions & {
  configuration: Configuration; busy: boolean; onChange: Change;
}) {
  const list = c.constraints ?? [];
  return <div className="names-editor">
    <InstalmentSection c={c} disabled={busy} onChange={onChange} />
    <section aria-label="Constraints" className="names-section">
      <h3>Constraints</h3>
      {list.length > 0 && <table className="field-table"><caption className="sr-only">Constraints</caption>
        <thead><tr><th>Name</th><th>Expression</th><th>Reason</th><th><span className="sr-only">Actions</span></th></tr></thead>
        <tbody>{list.map((_, at) => <ConstraintRow key={at} c={c} at={at} disabled={busy} onChange={onChange}
          api={api} vocabulary={vocabulary} vocabularyFailure={vocabularyFailure} />)}</tbody></table>}
      <Button type="button" variant="outline" size="sm" disabled={busy}
        onClick={() => onChange(setConstraints(c, [...list, { name: `constraint${list.length + 1}`, expression: 'true', reason: '' }]))}><Plus />Add constraint</Button>
    </section>
  </div>;
}
