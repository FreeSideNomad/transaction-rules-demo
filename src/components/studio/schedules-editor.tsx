import { Plus, Trash2 } from 'lucide-react';
import type { Adjustment, Configuration, EndType, Frequency, ScheduleType } from '../../lib/configuration-doc';
import { addSchedule, calendarChoices, removeSchedule, toggleCalendar, updateSchedule } from '../../lib/configuration-edit';
import type { AccountApi, ExpressionVocabulary } from '../../account-api';
import { Button } from '../ui/button';
import { ExpressionEditor } from './expression-editor';
import { Choice } from './configuration-controls';
import { NameCell, type Renamed } from './names-editor';
import { DiagnosticText } from './diagnostics-context';
import type { Presentation } from '../../lib/presentation-doc';
import type { VocabularyFailure } from './use-vocabulary';

const FREQUENCIES: { value: Frequency; label: string }[] = [
  { value: 'Daily', label: 'Daily' }, { value: 'Monthly', label: 'Monthly' }, { value: 'MonthEnd', label: 'Month end' },
];
const END_TYPES: { value: EndType; label: string }[] = [
  { value: 'NoEnd', label: 'No end' }, { value: 'EndDate', label: 'End date' }, { value: 'EndRepeats', label: 'Number of repeats' },
];
const ADJUSTMENTS: { value: Adjustment | ''; label: string }[] = [
  { value: '', label: 'Default (no adjustment)' },
  { value: 'AnyDay', label: 'No adjustment' },
  { value: 'NextBusinessDay', label: 'Next working day' },
  { value: 'PreviousBusinessDay', label: 'Previous working day' },
  { value: 'ClosestBusinessDayOrNext', label: 'Closest working day' },
  { value: 'NextBusinessDayThisMonthOrPrevious', label: 'Next working day this month, otherwise previous' },
];

interface Expressions { api: AccountApi; vocabulary?: ExpressionVocabulary; vocabularyFailure?: VocabularyFailure }

function CalendarBox({ name, schedule, checked, disabled, onToggle }: {
  name: string; schedule: string; checked: boolean; disabled: boolean; onToggle: (on: boolean) => void;
}) {
  return <label className="inline-field">
    <input type="checkbox" checked={checked} disabled={disabled} aria-label={`Calendar ${name} for ${schedule}`}
      onChange={event => onToggle(event.target.checked)} />{name}</label>;
}

function ScheduleBlock({ c, index, bound, document, disabled, onChange, onRename, api, vocabulary, vocabularyFailure }: Expressions & {
  c: Configuration; index: number; bound: string[]; document: Presentation | undefined; disabled: boolean;
  onChange: (next: Configuration) => void; onRename: (next: Renamed) => string | void;
}) {
  const item = c.schedule_types[index];
  const base = `/configuration/schedule_types/${index}`;
  const patch = (change: Partial<ScheduleType>) => onChange(updateSchedule(c, index, change));
  const expression = (label: string, place: 'schedule_interval' | 'schedule_start' | 'schedule_end' | 'schedule_repeats', member: string, value: string | null | undefined,
    set: (next: string) => Partial<ScheduleType>) =>
    <div className="note-field"><span>{label}</span>
      <ExpressionEditor label={`${label} of ${item.name}`} value={value ?? ''} disabled={disabled} place={place} pointer={`${base}/${member}`}
        configuration={c} api={api} vocabulary={vocabulary} vocabularyFailure={vocabularyFailure} onChange={next => patch(set(next))} /></div>;
  const calendars = calendarChoices(c, bound, item);
  const chosen = item.calendar_names ?? [];
  return <section aria-label={`Schedule ${item.name}`} className="names-section">
    <div className="names-row">
      <NameCell kind="schedule_type" noun="schedule" name={item.name} pointer={`${base}/name`} c={c} document={document} disabled={disabled} onRename={onRename} />
      <Button type="button" variant="ghost" size="icon-xs" aria-label={`Remove ${item.name}`} disabled={disabled}
        onClick={() => onChange(removeSchedule(c, index))}><Trash2 /></Button>
    </div>
    <label className="note-field">Frequency
      <Choice label={`Frequency of ${item.name}`} value={item.frequency} options={FREQUENCIES} disabled={disabled}
        onChange={value => patch({ frequency: value as Frequency })} /></label>
    {expression('Interval', 'schedule_interval', 'interval_expression', item.interval_expression, interval_expression => ({ interval_expression }))}
    {expression('Start', 'schedule_start', 'start_date_expression', item.start_date_expression, start_date_expression => ({ start_date_expression }))}
    <label className="note-field">End
      <Choice label={`End of ${item.name}`} value={item.end_type} options={END_TYPES} disabled={disabled}
        onChange={value => patch({ end_type: value as EndType })} /></label>
    {item.end_type === 'EndDate' && expression('End date', 'schedule_end', 'end_date_expression', item.end_date_expression, end_date_expression => ({ end_date_expression }))}
    {item.end_type === 'EndRepeats' && expression('Repeats', 'schedule_repeats', 'number_of_repeats_expression', item.number_of_repeats_expression,
      number_of_repeats_expression => ({ number_of_repeats_expression }))}
    <label className="note-field">Business-day adjustment
      <Choice label={`Business-day adjustment of ${item.name}`} value={item.business_day_adjustment ?? ''} options={ADJUSTMENTS} disabled={disabled}
        onChange={value => patch({ business_day_adjustment: value === '' ? undefined : value as Adjustment })} /></label>
    <fieldset className="calendar-choices"><legend>Calendars</legend>
      {calendars.length === 0 && <p className="hint">Calendars are chosen with the calendar selects.</p>}
      {calendars.map(name => <span key={name} className="calendar-choice">
        <CalendarBox name={name} schedule={item.name} checked={chosen.includes(name)} disabled={disabled}
          onToggle={on => onChange(toggleCalendar(c, index, name, on))} />
        {chosen.includes(name) && <DiagnosticText pointer={`${base}/calendar_names/${chosen.indexOf(name)}`} />}
      </span>)}
    </fieldset>
  </section>;
}

export function SchedulesEditor({ configuration: c, bound, document, busy, onChange, onRename, api, vocabulary, vocabularyFailure }: Expressions & {
  configuration: Configuration; bound: string[]; document: Presentation | undefined; busy: boolean;
  onChange: (next: Configuration) => void; onRename: (next: Renamed) => string | void;
}) {
  return <div className="names-editor">
    {c.schedule_types.map((_, index) => <ScheduleBlock key={index} c={c} index={index} bound={bound} document={document} disabled={busy}
      onChange={onChange} onRename={onRename} api={api} vocabulary={vocabulary} vocabularyFailure={vocabularyFailure} />)}
    <div><Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => onChange(addSchedule(c))}><Plus />Add schedule</Button></div>
  </div>;
}
