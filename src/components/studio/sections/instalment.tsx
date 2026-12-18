import { useState, type ReactNode } from 'react';
import type { Instalment, Rule, Timing } from '../../../lib/configuration-doc';
import { defaultInstalment, setConstraints, setInstalment } from '../../../lib/configuration-edit';
import { useDiagnostics } from '../diagnostics-context';
import { Button } from '../../ui/button';
import { ExpressionField, ExpressionSummary } from '../expression-field';
import { DetailsModal, DiagnosticBadge, EditableTable, SectionCard, TextCell, type Column } from '../ui';
import type { SectionProps } from './types';

const TIMINGS: [Timing, string][] = [['StartOfDay', 'start of day'], ['EndOfDay', 'end of day']];

function Choice({ label, value, options, onChange, disabled, pointer, tour }:
  { label: string; value: string; options: [string, string][]; onChange: (v: string) => void; disabled?: boolean; pointer: string; tour?: string }) {
  const { props } = useDiagnostics(pointer);
  return <>
    <select aria-label={label} data-tour={tour} value={value} disabled={disabled} {...props} onChange={event => onChange(event.target.value)}>
      {!options.some(([v]) => v === value) && <option value={value}>{value}</option>}
      {options.map(([v, text]) => <option key={v} value={v}>{text}</option>)}
    </select>
    <DiagnosticBadge pointer={pointer} />
  </>;
}

function Field({ title, children }: { title: string; children: ReactNode }) {
  return <div className="studio-field"><span className="studio-field-label">{title}</span>{children}</div>;
}

export function InstalmentSection({ configuration: c, presentation: p, readOnly, edit, api }: SectionProps) {
  const instalment = c.instalment ?? undefined;
  // The constraint whose rule is open in the details modal.
  const [open, setOpen] = useState<number>();
  const label = (kind: 'positions' | 'dates' | 'transaction_types', name: string) => p?.[kind]?.[name]?.label || name;
  const names = (list: string[], kind: 'positions' | 'dates'): [string, string][] => list.map(n => [n, label(kind, n)]);
  const patch = (change: Partial<Instalment>) => edit(cc => cc.instalment ? { configuration: setInstalment(cc, { ...cc.instalment, ...change }) } : { configuration: cc });
  const turn = (on: boolean) => edit(cc => ({ configuration: setInstalment(cc, on ? defaultInstalment(cc) : null) }));

  const constraints = c.constraints ?? [];
  const setRule = (at: number, change: Partial<Rule>) =>
    edit(cc => ({ configuration: setConstraints(cc, (cc.constraints ?? []).map((r, i) => i === at ? { ...r, ...change } : r)) }));
  const columns: Column<Rule>[] = [
    { key: 'name', header: 'Name', width: '20%', cell: (r, i) => <TextCell label={`Name of constraint ${i + 1}`} tour={`constraint:${r.name}:name`} value={r.name} readOnly={readOnly}
      pointer={`/configuration/constraints/${i}/name`} onCommit={name => setRule(i, { name })} /> },
    { key: 'expression', header: 'Rule', width: '38%', cell: (r, i) => <ExpressionSummary label={`Rule of constraint ${i + 1}`} value={r.expression}
      pointer={`/configuration/constraints/${i}/expression`} configuration={c} presentation={p} /> },
    { key: 'reason', header: 'Message', width: '30%', cell: (r, i) => <TextCell label={`Message of constraint ${i + 1}`} tour={`constraint:${r.name}:reason`} value={r.reason} readOnly={readOnly}
      pointer={`/configuration/constraints/${i}/reason`} onCommit={reason => setRule(i, { reason })} /> },
    { key: 'details', header: 'Details', width: '12%', cell: (r, i) => <Button type="button" variant="outline" size="sm" aria-label={`Details of constraint ${i + 1}`}
      data-tour={`constraint:${r.name}:details`} onClick={() => setOpen(i)}>{readOnly ? 'Details' : 'Edit'}</Button> },
  ];
  const shown = open === undefined ? undefined : constraints[open];
  const base = '/configuration/instalment';

  return <>
    <SectionCard title="Instalment" tour="instalment" summary="A repayment that is solved so a position reaches zero, and paid on a schedule.">
      <div className="studio-fields">
        <label className="studio-check"><input type="checkbox" aria-label="Instalment on" data-tour="studio:instalment:enabled" checked={Boolean(instalment)} disabled={readOnly}
          onChange={event => turn(event.target.checked)} />Instalment on</label>
      </div>
      {!instalment ? <div className="studio-empty">This account type has no instalment. Turn it on to solve a repayment for a position and pay it on a schedule.</div>
        : <div className="studio-fields">
          <Field title="Timing"><Choice label="Timing" tour="studio:instalment:timing" value={instalment.timing} options={TIMINGS} disabled={readOnly} pointer={base + '/timing'}
            onChange={timing => patch({ timing: timing as Timing })} /></Field>
          <Field title="Paid on schedule"><Choice label="Paid on schedule" tour="studio:instalment:schedule" value={instalment.schedule} disabled={readOnly} pointer={base + '/schedule'}
            options={c.schedule_types.map((s): [string, string] => [s.name, s.name])} onChange={schedule => patch({ schedule })} /></Field>
          <Field title="Posts"><Choice label="Posts" tour="studio:instalment:transaction-type" value={instalment.transaction_type} disabled={readOnly} pointer={base + '/transaction_type'}
            options={c.transaction_types.map((t): [string, string] => [t.name, label('transaction_types', t.name)])}
            onChange={transaction_type => patch({ transaction_type })} /></Field>
          <Field title="Solve so this position reaches zero"><Choice label="Solve so this position reaches zero" tour="studio:instalment:position" value={instalment.solve_for_zero_position}
            options={names(c.positions, 'positions')} disabled={readOnly} pointer={base + '/solve_for_zero_position'}
            onChange={solve_for_zero_position => patch({ solve_for_zero_position })} /></Field>
          <Field title="Solve for date"><Choice label="Solve for date" tour="studio:instalment:date" value={instalment.solve_for_date} options={names(c.dates, 'dates')}
            disabled={readOnly} pointer={base + '/solve_for_date'} onChange={solve_for_date => patch({ solve_for_date })} /></Field>
        </div>}
    </SectionCard>
    <SectionCard title="Constraints" tour="constraints" summary="What must hold for every posting. The message is shown when a rule fails.">
      <EditableTable label="Constraints" wide columns={columns} rows={constraints} rowKey={(_, i) => String(i)} readOnly={readOnly}
        rowTour={r => `constraint:${r.name}`} empty="No constraints yet." addLabel="Add constraint" addTour="constraints:add"
        onAdd={() => edit(cc => ({ configuration: setConstraints(cc, [...(cc.constraints ?? []), { name: 'constraint' + ((cc.constraints?.length ?? 0) + 1), expression: 'true', reason: '' }]) }))}
        rowMenu={(_, i) => [{ label: 'Delete', onSelect: () => edit(cc => ({ configuration: setConstraints(cc, (cc.constraints ?? []).filter((_, at) => at !== i)) })) }]} />
    </SectionCard>
    <DetailsModal title={shown ? 'Constraint ' + shown.name : 'Constraint'} open={shown !== undefined} onClose={() => setOpen(undefined)}>
      {shown && open !== undefined && <div className="studio-panel-fields">
        <Field title="Rule"><ExpressionField label={`Rule of constraint ${open + 1}`} value={shown.expression} readOnly={readOnly}
          place="constraint" tour={`constraint:${shown.name}:expression`} pointer={`/configuration/constraints/${open}/expression`} configuration={c} presentation={p} api={api}
          onCommit={expression => setRule(open, { expression })} /></Field>
        <Field title="Message"><span>{shown.reason || <span className="studio-muted">No message yet. Enter it in the table.</span>}</span></Field>
      </div>}
    </DetailsModal>
  </>;
}
