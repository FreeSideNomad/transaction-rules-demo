import { Plus, Trash2 } from 'lucide-react';
import type { AccountTypeDisplay } from '../../account-api';
import { originLabels, type Origin } from '../../lib/presentation';
import type { Presentation } from '../../lib/presentation-doc';
import { setLedger, setOverview, setSchedule } from '../../lib/presentation-edit';
import { Button } from '../ui/button';
import { DiagnosticText, useDiagnostics } from './diagnostics-context';
import { OrderedPicker } from './ordered-picker';

interface Props {
  document: Presentation; display: AccountTypeDisplay | undefined; positions: string[];
  onChange: (next: Presentation) => void; disabled: boolean;
}

const labelFor = (display: AccountTypeDisplay | undefined, name: string) =>
  display?.positions.find(position => position.name === name)?.label ?? name;

export function OverviewEditor({ document, display, positions, onChange, disabled }: Props) {
  const overview = document.overview ?? {};
  const options = positions.map(name => ({ value: name, label: labelFor(display, name) }));
  const featured = overview.featured_positions;
  const series = overview.chart?.series ?? [];
  const setSeries = (next: typeof series) => onChange(setOverview(document, { chart: next.length ? { series: next } : undefined }));
  const patchSeries = (index: number, patch: Partial<(typeof series)[number]>) =>
    setSeries(series.map((item, at) => at === index ? { ...item, ...patch } : item));
  const dSummary = useDiagnostics('/overview/summary_position');
  const dInstalment = useDiagnostics('/overview/summary_instalment/label');
  return <>
    {featured === undefined ? <div className="actions">
      <p className="hint">Default: {display?.overview.featured_positions.map(name => labelFor(display, name)).join(', ') || 'none'}.</p>
      <Button type="button" variant="outline" size="sm" disabled={disabled || !display}
        onClick={() => display && onChange(setOverview(document, { featured_positions: display.overview.featured_positions }))}>Choose featured positions</Button>
    </div> : <>
      <OrderedPicker label="Featured positions" items={featured} options={options} disabled={disabled}
        onChange={items => onChange(setOverview(document, { featured_positions: items }))} />
      <div className="actions"><Button type="button" variant="outline" size="sm" disabled={disabled}
        onClick={() => onChange(setOverview(document, { featured_positions: undefined }))}>Use default featured positions</Button></div>
    </>}
    <DiagnosticText pointer="/overview/featured_positions" deep />
    <label>Summary position <select aria-label="Summary position" value={overview.summary_position ?? ''} disabled={disabled} {...dSummary.props}
      onChange={event => onChange(setOverview(document, { summary_position: event.target.value || undefined }))}>
      <option value="">Default</option>
      {options.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
    </select></label>
    <DiagnosticText pointer="/overview/summary_position" />
    <label>Summary instalment label <input type="text" aria-label="Summary instalment label" placeholder="e.g. Monthly payment"
      value={overview.summary_instalment?.label ?? ''} disabled={disabled} {...dInstalment.props}
      onChange={event => onChange(setOverview(document, { summary_instalment: event.target.value ? { label: event.target.value } : undefined }))} /></label>
    <p className="hint">Forecast accounts show their first instalment under this label in the account list, since their positions stay at the opening values.</p>
    <DiagnosticText pointer="/overview/summary_instalment" deep />
    {series.map((item, index) => {
      const n = index + 1;
      return <div key={index} className="inline-form">
        <select aria-label={`Position for series ${n}`} value={item.position} disabled={disabled}
          onChange={event => patchSeries(index, { position: event.target.value })}>
          {(options.some(option => option.value === item.position) ? options : [...options, { value: item.position, label: item.position }])
            .map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
        </select>
        <input aria-label={`Label for series ${n}`} value={item.label ?? ''} placeholder={labelFor(display, item.position)} disabled={disabled}
          onChange={event => patchSeries(index, { label: event.target.value })} />
        <Button type="button" variant="ghost" size="icon-xs" aria-label={`Remove series ${n}`} disabled={disabled}
          onClick={() => setSeries(series.filter((_, at) => at !== index))}><Trash2 /></Button>
        <DiagnosticText pointer={'/overview/chart/series/' + index} deep />
      </div>;
    })}
    <div className="actions"><Button type="button" variant="outline" size="sm" disabled={disabled || positions.length === 0}
      onClick={() => setSeries([...series, { position: positions[0] }])}><Plus /> Add series</Button></div>
  </>;
}

const constants = [['value_date', 'Value date'], ['action_date', 'Action date'], ['transaction_type', 'Transaction type'],
  ['origin', 'Origin'], ['amount', 'Amount']] as const;

export function LedgerEditor({ document, display, positions, onChange, disabled }: Props) {
  const ledger = document.ledger ?? {};
  const options = [...constants.map(([value, label]) => ({ value, label })),
    ...positions.map(name => ({ value: 'running:' + name, label: 'Running ' + labelFor(display, name) }))];
  const filters = ledger.default_filters ?? display?.ledger.default_filters;
  const origins = Object.keys(originLabels) as Origin[];
  const setFilters = (next: { origins: Origin[]; show_accruals: boolean }) => onChange(setLedger(document, { default_filters: next }));
  return <>
    {ledger.columns === undefined ? <div className="actions">
      <p className="hint">Default: {display?.ledger.columns.map(column => options.find(option => option.value === column)?.label ?? column).join(', ') || 'none'}.</p>
      <Button type="button" variant="outline" size="sm" disabled={disabled || !display}
        onClick={() => display && onChange(setLedger(document, { columns: display.ledger.columns }))}>Choose ledger columns</Button>
    </div> : <OrderedPicker label="Ledger columns" items={ledger.columns} options={options} disabled={disabled}
      onChange={items => onChange(setLedger(document, { columns: items }))} />}
    <DiagnosticText pointer="/ledger/columns" deep />
    {filters && <div className="check-row"><span>Default filters</span>
      {origins.map(origin => <label key={origin} className="check"><input type="checkbox" disabled={disabled}
        checked={filters.origins.includes(origin)} aria-label={`Show ${originLabels[origin]} postings by default`}
        onChange={event => setFilters({ ...filters, origins: origins.filter(item => item === origin ? event.target.checked : filters.origins.includes(item)) })} />
        {' '}{originLabels[origin]}</label>)}
      <label className="check"><input type="checkbox" disabled={disabled} checked={filters.show_accruals} aria-label="Show accruals by default"
        onChange={event => setFilters({ ...filters, show_accruals: event.target.checked })} /> Accruals</label>
    </div>}
    <DiagnosticText pointer="/ledger/default_filters" deep />
  </>;
}

const scheduleOptions = [{ value: 'due_date', label: 'Due date' }, { value: 'status', label: 'Status' }, { value: 'amount', label: 'Amount' }];

export function ScheduleEditor({ document, display, onChange, disabled }: Omit<Props, 'positions'>) {
  const schedule = document.schedule ?? {};
  const dFixable = useDiagnostics('/schedule/fixable');
  return <>
    {schedule.columns === undefined ? <div className="actions">
      <p className="hint">Default: {display?.schedule.columns.map(column => scheduleOptions.find(option => option.value === column)?.label ?? column).join(', ') || 'none'}.</p>
      <Button type="button" variant="outline" size="sm" disabled={disabled || !display}
        onClick={() => display && onChange(setSchedule(document, { columns: display.schedule.columns }))}>Choose schedule columns</Button>
    </div> : <OrderedPicker label="Schedule columns" items={schedule.columns} options={scheduleOptions} disabled={disabled}
      onChange={items => onChange(setSchedule(document, { columns: items }))} />}
    <DiagnosticText pointer="/schedule/columns" deep />
    <label>Instalments can be fixed <select aria-label="Instalments can be fixed" disabled={disabled} {...dFixable.props}
      value={schedule.fixable === undefined ? '' : String(schedule.fixable)}
      onChange={event => onChange(setSchedule(document, { fixable: event.target.value === '' ? undefined : event.target.value === 'true' }))}>
      <option value="">Default{display ? ` (${display.schedule.fixable ? 'Yes' : 'No'})` : ''}</option><option value="true">Yes</option><option value="false">No</option>
    </select></label>
    <DiagnosticText pointer="/schedule/fixable" />
  </>;
}
