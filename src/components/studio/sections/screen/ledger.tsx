import { labelWithin, originLabels, type Origin } from '../../../../lib/presentation';
import { setLedger, setSchedule } from '../../../../lib/presentation-edit';
import { DiagnosticText, useDiagnostics } from '../../diagnostics-context';
import { SectionCard } from '../../ui';
import { useApply } from '../opening/fields';
import type { SectionProps } from '../types';
import { OrderedList } from './ordered';

const COLUMNS = [['value_date', 'Value date'], ['action_date', 'Action date'], ['transaction_type', 'Transaction type'], ['origin', 'Origin'], ['amount', 'Amount']];
const SCHEDULE_COLUMNS = [{ value: 'due_date', label: 'Due date' }, { value: 'status', label: 'Status' }, { value: 'amount', label: 'Amount' }];
const ORIGINS = Object.keys(originLabels) as Origin[];

export function LedgerCard({ presentation, names, display, readOnly, edit }: SectionProps) {
  const apply = useApply(edit);
  const ledger = presentation?.ledger ?? {};
  const options = [...COLUMNS.map(([value, label]) => ({ value, label })),
    ...(names?.positions ?? []).map(name => ({ value: 'running:' + name, label: 'Running ' + labelWithin(display?.positions ?? [], presentation?.positions, name) }))];
  const columns = ledger.columns ?? display?.ledger.columns ?? COLUMNS.map(([value]) => value);
  const filters = ledger.default_filters ?? display?.ledger.default_filters;
  const setFilters = (next: NonNullable<typeof filters>) => apply(p => setLedger(p, { default_filters: next }));
  const dFilters = useDiagnostics('/ledger/default_filters', true);
  return <SectionCard title="Ledger" tour="screen-ledger" summary="The postings table: which columns, in which order, and what it shows to begin with.">
    <div className="studio-panel-fields">
      <div className="studio-field"><span className="studio-field-label">Columns</span>
        <OrderedList label="Ledger columns" scope="ledger" items={columns} options={options} readOnly={readOnly} empty="No columns."
          onChange={items => apply(p => setLedger(p, { columns: items }))} />
        <DiagnosticText pointer="/ledger/columns" deep /></div>
      {filters && <div className="studio-field"><span className="studio-field-label">Shown by default</span>
        <div className="studio-check-row" {...dFilters.props}>
          {ORIGINS.map(origin => <label key={origin} className="studio-check"><input type="checkbox" disabled={readOnly}
            checked={filters.origins.includes(origin)} aria-label={`Show ${originLabels[origin]} postings by default`}
            onChange={event => setFilters({ ...filters, origins: ORIGINS.filter(item => item === origin ? event.target.checked : filters.origins.includes(item)) })} />{originLabels[origin]}</label>)}
          <label className="studio-check"><input type="checkbox" disabled={readOnly} checked={filters.show_accruals} aria-label="Show accruals by default"
            onChange={event => setFilters({ ...filters, show_accruals: event.target.checked })} />Accruals</label>
        </div>
        <DiagnosticText pointer="/ledger/default_filters" deep /></div>}
    </div>
  </SectionCard>;
}

export function ScheduleCard({ presentation, display, readOnly, edit }: SectionProps) {
  const apply = useApply(edit);
  const schedule = presentation?.schedule ?? {};
  const columns = schedule.columns ?? display?.schedule.columns ?? SCHEDULE_COLUMNS.map(option => option.value);
  const dFixable = useDiagnostics('/schedule/fixable');
  return <SectionCard title="Schedule" tour="screen-schedule" summary="The instalment schedule of an account that has one.">
    <div className="studio-panel-fields">
      <div className="studio-field"><span className="studio-field-label">Columns</span>
        <OrderedList label="Schedule columns" scope="schedule" items={columns} options={SCHEDULE_COLUMNS} readOnly={readOnly} empty="No columns."
          onChange={items => apply(p => setSchedule(p, { columns: items }))} />
        <DiagnosticText pointer="/schedule/columns" deep /></div>
      <div className="studio-field"><span className="studio-field-label">Instalments can be fixed</span>
        <select aria-label="Instalments can be fixed" data-tour="studio:schedule-view:fixable" disabled={readOnly} {...dFixable.props}
          value={schedule.fixable === undefined ? '' : String(schedule.fixable)}
          onChange={event => apply(p => setSchedule(p, { fixable: event.target.value === '' ? undefined : event.target.value === 'true' }))}>
          <option value="">Default{display ? ` (${display.schedule.fixable ? 'Yes' : 'No'})` : ''}</option><option value="true">Yes</option><option value="false">No</option></select>
        <DiagnosticText pointer="/schedule/fixable" /></div>
    </div>
  </SectionCard>;
}
