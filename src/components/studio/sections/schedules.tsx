import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Plus } from 'lucide-react';
import type { CalendarRevision, ExpressionPlace } from '../../../account-api';
import { ADJUSTMENTS, ADJUSTMENT_LABELS, type Adjustment, frequencyChoice, frequencyFields, type EndType, type FrequencyChoice, type ScheduleType } from '../../../lib/configuration-doc';
import { addSchedule, calendarChoices, removeSchedule, toggleCalendar, updateSchedule } from '../../../lib/configuration-edit';
import { isRealDate } from '../../../lib/rate-tables';
import { rename } from '../../../lib/configuration-rename';
import { isoDay, toggleHoliday, weekendDays, type Holiday } from '../../../lib/calendar-days';
import { effectiveCalendar } from '../../../lib/calendar-resolve';
import { scheduleDates, type PreviewCalendar } from '../../../lib/schedule-preview';
import { calendarBody, changeCount, editCalendar, editHolidays, holidaysOf, isDefaultCalendar, switchRevision } from '../../../lib/studio-calendar-edits';
import type { Draft } from '../../../lib/studio-drafts';
import { Button } from '../../ui/button';
import { useDiagnostics } from '../diagnostics-context';
import { ExpressionField, ExpressionSummary } from '../expression-field';
import { MonthGrid } from '../month-grid';
import { DiagnosticBadge, DetailsModal, EditableTable, InlineName, SectionCard, TextCell, type Column } from '../ui';
import { settled, useDriver } from '../tour-drivers';
import type { SectionProps } from './types';

const FREQUENCIES: [FrequencyChoice, string][] = [['Daily', 'Daily'], ['Monthly', 'Monthly'], ['MonthEnd', 'Month end']];
const END_TYPES: [EndType, string][] = [['NoEnd', 'No end'], ['EndDate', 'End date'], ['EndRepeats', 'Number of repeats']];

/** A day of month other than the month end is set in the advanced JSON; the table and the details say it. */
function frequencyText(s: ScheduleType) {
  const choice = frequencyChoice(s);
  const name = FREQUENCIES.find(([v]) => v === choice)?.[1] ?? choice;
  return choice === 'Monthly' && s.day_of_month_expression ? `${name}, on day ${s.day_of_month_expression}` : name;
}

function Pick({ label, value, options, onChange, disabled, pointer, tour }:
  { label: string; value: string; options: [string, string][]; onChange: (v: string) => void; disabled?: boolean; pointer?: string; tour?: string }) {
  const { props } = useDiagnostics(pointer);
  return <>
    <select aria-label={label} data-tour={tour} value={value} disabled={disabled} {...props} onChange={event => onChange(event.target.value)}>
      {options.map(([v, text]) => <option key={v} value={v}>{text}</option>)}
    </select>
    {pointer && <DiagnosticBadge pointer={pointer} />}
  </>;
}

function Field({ title, children }: { title: string; children: ReactNode }) {
  return <div className="studio-field"><span className="studio-field-label">{title}</span>{children}</div>;
}

function Preview({ schedule, calendar, note }: { schedule: ScheduleType; calendar?: PreviewCalendar; note?: string }) {
  const [from, setFrom] = useState(() => isoDay(new Date()));
  const dates = scheduleDates(schedule, from, 6, calendar);
  const unmoved = scheduleDates({ ...schedule, business_day_adjustment: undefined }, from, 6);
  return <div className="studio-preview-row" data-tour={`schedule:${schedule.name}:preview`}>
    <h3>Next dates of {schedule.name}</h3>
    <label className="studio-preview-from">Preview from
      <input aria-label="Preview from" className="mono" inputMode="numeric" value={from} onChange={event => setFrom(event.target.value)} /></label>
    {note && <p className="studio-muted">{note}</p>}
    {dates
      ? <ul className="studio-dates">{dates.map((item, i) => <li key={i} className={item.moved ? 'moved' : undefined}
        title={item.moved ? 'Moved from ' + unmoved?.[i]?.date : undefined}>{item.moved && '↷ '}{item.date}</li>)}</ul>
      : <p className="studio-muted">{isRealDate(from) ? 'Dates depend on an account value; open an account to see them.' : 'Enter a start date like 2027-01-01.'}</p>}
  </div>;
}

type CardProps = { binding: Draft['bindings'][number]; props: SectionProps; body?: Record<string, unknown>; edited: boolean; reveal?: Reveal };
/** Asks a calendar card to open at a month, as a click on its Edit holidays button and the month picker does. */
type Reveal = { name: string; month: string; seq: number };

function CalendarCard({ binding, props, body, edited, reveal }: CardProps) {
  const { api, draft, updateDraft, calendars, readOnly } = props;
  const [revisions, setRevisions] = useState<CalendarRevision[]>([]);
  const [open, setOpen] = useState(false);
  const [month, setMonth] = useState(() => isoDay(new Date()).slice(0, 7));
  const name = binding.name;
  useEffect(() => { if (reveal?.name === name) { setOpen(true); setMonth(reveal.month); } }, [reveal?.seq]);
  useEffect(() => {
    let active = true;
    api.listCalendars(name).then(list => { if (active) setRevisions([...list].sort((a, b) => b.number - a.number)); }, () => undefined);
    return () => { active = false; };
  }, [api, name]);

  const edit = draft?.calendar_edits[name];
  const base = calendars[binding.revision];
  const holidays = body ? holidaysOf(body) : [];
  const isDefault = body ? isDefaultCalendar(body) : false;
  const changes = edit ? changeCount(holidays, base ? holidaysOf(base.calendar) : []) + (base && isDefault !== isDefaultCalendar(base.calendar) ? 1 : 0) : 0;
  const mutate = (change: (current: Holiday[]) => Holiday[]) => updateDraft?.(d => editHolidays(d, name, change, calendars));
  const pick = (revision: string) => {
    if (revision === binding.revision) return;
    if (edit && !confirm('Changing the revision drops the changes made to ' + name + ' in this draft. Continue?')) return;
    updateDraft?.(d => switchRevision(d, name, revision));
  };

  const months = useMemo(() => {
    const now = new Date();
    const around = Array.from({ length: 24 }, (_, i) => isoDay(new Date(now.getFullYear(), now.getMonth() - 12 + i, 1)).slice(0, 7));
    return [...new Set([...around, ...holidays.map(h => h.value.slice(0, 7)), month])].sort();
  }, [holidays, month]);
  const inMonth = holidays.filter(h => h.value.startsWith(month + '-'));
  const columns: Column<Holiday>[] = [
    { key: 'date', header: 'Date', width: '34%', cell: row => <span className="mono">{row.value}</span> },
    { key: 'description', header: 'Description', width: '58%', cell: row =>
      <TextCell label={'Description of ' + row.value} value={row.description} readOnly={readOnly}
        onCommit={value => mutate(list => list.map(h => h.value === row.value ? { ...h, description: value } : h))} /> },
  ];

  const number = base?.number;
  const summary = edit?.base_revision === ''
    ? `New calendar${isDefault ? ' · default' : ''} · ${holidays.length} holiday${holidays.length === 1 ? '' : 's'} · publishes as revision 1`
    : <>Bound: revision {number ?? '…'}{isDefault && ' · default'}{edited && <> · edited in this draft ({changes} change{changes === 1 ? '' : 's'}){number !== undefined && <> · publishes as revision {number + 1}</>}</>}</>;
  const known = revisions.some(r => r.revision === binding.revision);
  return <SectionCard title={'Calendar ' + name} tour={`calendar:${name}`} summary={summary} actions={<>
    {!readOnly && <Pick label={'Revision of ' + name} value={binding.revision} disabled={!known}
      options={known ? revisions.map(r => [r.revision, 'Revision ' + r.number]) : [[binding.revision, 'Revision ' + (number ?? 'new')]]}
      onChange={pick} />}
    <Button type="button" variant="outline" size="sm" data-tour={`calendar:${name}:edit`} disabled={!body}
      onClick={() => setOpen(true)}>{readOnly ? 'View holidays' : 'Edit holidays'}</Button>
  </>}>
    <DetailsModal title={'Holidays of ' + name} open={open && Boolean(body)} onClose={() => setOpen(false)}>
    {body && <label className="studio-cal-default">
      <input type="checkbox" checked={isDefault} disabled={readOnly} aria-label={`Default calendar ${name}`}
        data-tour={`calendar:${name}:default`}
        onChange={event => updateDraft?.(d => editCalendar(d, name, b => ({ ...b, is_default: event.target.checked }), calendars))} />
      Default calendar: new accounts start with this calendar chosen
    </label>}
    {body && <div className="studio-cal-body">
      <div className="studio-month">
        <select aria-label="Month" value={month} onChange={event => setMonth(event.target.value)}>
          {months.map(m => <option key={m} value={m}>{m}</option>)}
        </select>
        <MonthGrid month={month} holidays={holidays} weekends={weekendDays(body)} readOnly={readOnly} tourPrefix={`calendar:${name}`}
          onToggle={iso => mutate(list => toggleHoliday(list, iso))} />
      </div>
      <div className="studio-holidays">
        <EditableTable label={`Holidays of ${name} in ${month}`} columns={columns} rows={inMonth} rowKey={row => row.value} readOnly={readOnly}
          empty="No holidays in this month. Click a day to add one."
          rowMenu={row => [{ label: 'Remove holiday', onSelect: () => mutate(list => list.filter(h => h.value !== row.value)) }]} />
      </div>
    </div>}
    </DetailsModal>
  </SectionCard>;
}

function AddCalendar({ props }: { props: SectionProps }) {
  const { api, draft, updateDraft } = props;
  const [known, setKnown] = useState<CalendarRevision[]>([]);
  const [choice, setChoice] = useState('');
  const [typed, setTyped] = useState('');
  const [problem, setProblem] = useState<string>();
  useEffect(() => {
    let active = true;
    api.listCalendars().then(list => { if (active) setKnown(list); }, () => undefined);
    return () => { active = false; };
  }, [api]);
  const bound = new Set(draft?.bindings.map(b => b.name));
  const latest = [...known].sort((a, b) => b.number - a.number).filter((r, i, all) => all.findIndex(x => x.lineage === r.lineage) === i && !bound.has(r.lineage));
  const bind = () => {
    const found = latest.find(r => r.lineage === choice);
    if (!found) return;
    updateDraft?.(d => ({ ...d, bindings: [...d.bindings, { name: found.lineage, revision: found.revision }] }));
    setChoice('');
  };
  const create = () => {
    const name = typed.trim();
    if (!name) return setProblem('Enter a name.');
    if (bound.has(name) || known.some(r => r.lineage === name)) return setProblem('A calendar called ' + name + ' already exists.');
    updateDraft?.(d => ({ ...d, bindings: [...d.bindings, { name, revision: '' }],
      calendar_edits: { ...d.calendar_edits, [name]: { base_revision: '', calendar: { name, is_default: false, holidays: [] } } } }));
    setTyped(''); setProblem(undefined);
  };
  return <SectionCard title="Add calendar" summary="Bind a published calendar, or start a new one with no holidays.">
    <div className="studio-cal-tools">
      <select aria-label="Calendar to bind" data-tour="studio:add-calendar:choice" value={choice} onChange={event => setChoice(event.target.value)}>
        <option value="">Choose a calendar…</option>
        {latest.map(r => <option key={r.lineage} value={r.lineage}>{r.lineage}</option>)}
      </select>
      <Button type="button" variant="outline" data-tour="studio:add-calendar:bind" disabled={!choice} onClick={bind}><Plus />Bind calendar</Button>
      <input aria-label="New calendar name" className="mono" value={typed} placeholder="new_calendar" aria-invalid={problem ? true : undefined}
        onChange={event => { setTyped(event.target.value); setProblem(undefined); }}
        onKeyDown={event => { if (event.key === 'Enter' && !event.nativeEvent.isComposing) { event.preventDefault(); create(); } }} />
      <Button type="button" variant="outline" onClick={create}><Plus />Create calendar</Button>
      {problem && <small className="field-error" role="alert">{problem}</small>}
    </div>
  </SectionCard>;
}

export function SchedulesSection(props: SectionProps) {
  const { configuration: c, presentation, readOnly, edit, draft, updateDraft, calendars, api } = props;
  const [panel, setPanel] = useState<string>();
  const [reveal, setReveal] = useState<Reveal>();
  // A draft's calendars come with its bindings, a published revision's with the revision.
  const bindings = draft?.bindings ?? props.bindings ?? [];
  const bound = bindings.map(b => b.name);
  const bodyOf = (name: string) => calendarBody(name, bindings, draft, calendars);
  const patch = (index: number, change: Partial<ScheduleType>) => edit(cc => ({ configuration: updateSchedule(cc, index, change) }));
  const renameSchedule = (from: string) => (to: string) => {
    const attempt = rename(c, presentation, 'schedule_type', from, to);
    if ('problem' in attempt) return attempt.problem;
    edit((cc, p) => { const next = rename(cc, p, 'schedule_type', from, to); return 'problem' in next ? { configuration: cc, presentation: p } : next; });
    if (panel === from) setPanel(to);
    return undefined;
  };
  const usedBy = (name: string) => [
    ...c.scheduled_transactions.filter(t => t.schedule === name).map(t => t.name),
    ...(c.instalment?.schedule === name ? ['the instalment'] : []),
  ];

  // Toggling a day is a click on it in the month grid: the same holiday edit on the draft.
  const current = useRef({ draft, calendars, reveal });
  current.current = { draft, calendars, reveal };
  useDriver('toggleHoliday', async (calendar, date) => {
    if (!current.current.draft?.bindings.some(b => b.name === calendar)) throw new Error(`toggleHoliday: ${calendar} is not bound to this draft.`);
    if (!isRealDate(date)) throw new Error('toggleHoliday: use a date like 2027-01-01.');
    const body = () => { const now = current.current; const binding = now.draft?.bindings.find(b => b.name === calendar);
      return binding ? now.draft?.calendar_edits[calendar]?.calendar ?? now.calendars[binding.revision]?.calendar : undefined; };
    try { await settled(() => body() !== undefined); } catch { throw new Error(`toggleHoliday: ${calendar} has not loaded.`); }
    setReveal(previous => ({ name: calendar, month: date.slice(0, 7), seq: (previous?.seq ?? 0) + 1 }));
    const before = holidaysOf(body()!).some(h => h.value === date);
    updateDraft?.(d => editHolidays(d, calendar, list => toggleHoliday(list, date), current.current.calendars));
    await settled(() => holidaysOf(body()!).some(h => h.value === date) !== before);
  });

  // The editable parts of a schedule, shown in its details modal, where each has the room it needs.
  const controls = (s: ScheduleType, i: number) => {
    const key = (name: string) => `schedule:${s.name}:${name}`;
    const where = `/configuration/schedule_types/${i}`;
    const text = (field: string, member: keyof ScheduleType, value: string | null | undefined, place: ExpressionPlace, tour?: string) =>
      <ExpressionField label={field} value={value ?? ''} readOnly={readOnly} place={place} pointer={`${where}/${member}`}
        configuration={c} presentation={presentation} api={api} tour={tour} onCommit={next => patch(i, { [member]: next })} />;
    const choices = calendarChoices(c, bound, s);
    const chosen = s.calendar_names ?? [];
    return {
      frequency: <Pick label="Frequency" value={frequencyChoice(s)} options={FREQUENCIES} disabled={readOnly}
        pointer={`${where}/frequency`} tour={key('frequency')} onChange={v => patch(i, frequencyFields(v as FrequencyChoice))} />,
      every: text('Every', 'interval_expression', s.interval_expression, 'schedule_interval', key('interval')),
      starts: text('Starts', 'start_date_expression', s.start_date_expression, 'schedule_start', key('start')),
      rule: <Pick label="Business-day rule" value={s.business_day_adjustment ?? 'AnyDay'} disabled={readOnly}
        options={ADJUSTMENTS.map(a => [a, ADJUSTMENT_LABELS[a]])} pointer={`${where}/business_day_adjustment`} tour={key('adjustment')}
        onChange={v => patch(i, { business_day_adjustment: v === 'AnyDay' ? undefined : v as Adjustment })} />,
      calendars: choices.length === 0 ? <span className="studio-muted">None bound</span>
        : <div className="studio-cals">{choices.map(name => <label key={name}>
          <input type="checkbox" checked={chosen.includes(name)} disabled={readOnly} aria-label={'Calendar ' + name} data-tour={key('calendar:' + name)}
            onChange={event => edit(cc => ({ configuration: toggleCalendar(cc, i, name, event.target.checked) }))} />{name}
          {chosen.includes(name) && <DiagnosticBadge pointer={`${where}/calendar_names/${chosen.indexOf(name)}`} />}</label>)}</div>,
      end: <Pick label="End" value={s.end_type} options={END_TYPES} disabled={readOnly}
        pointer={`${where}/end_type`} tour={key('end-type')} onChange={v => patch(i, { end_type: v as EndType })} />,
      endDate: s.end_type === 'EndDate' ? text('End date', 'end_date_expression', s.end_date_expression, 'schedule_end', key('end')) : undefined,
      repeats: s.end_type === 'EndRepeats' ? text('Repeats', 'number_of_repeats_expression', s.number_of_repeats_expression, 'schedule_repeats', key('end')) : undefined,
    };
  };

  // A row only reads: formulas as chips, choices as their text. Nothing in a cell is edited but the name.
  const at = (i: number, member: string) => `/configuration/schedule_types/${i}/${member}`;
  const formula = (s: ScheduleType, i: number, field: string, member: 'interval_expression' | 'start_date_expression') =>
    <ExpressionSummary label={`${field} of ${s.name}`} value={s[member] ?? ''} pointer={at(i, member)} configuration={c} presentation={presentation} />;
  const columns: Column<ScheduleType>[] = [
    { key: 'name', header: 'Name', width: '16%', cell: s => <InlineName label={s.name} value={s.name} tour={`schedule:${s.name}:name`} readOnly={readOnly} onRename={renameSchedule(s.name)} /> },
    { key: 'frequency', header: 'Frequency', width: '11%', cell: (s, i) => <>{frequencyText(s)}<DiagnosticBadge pointer={at(i, 'frequency')} /><DiagnosticBadge pointer={at(i, 'day_of_month_expression')} /></> },
    { key: 'every', header: 'Every', width: '13%', cell: (s, i) => formula(s, i, 'Every', 'interval_expression') },
    { key: 'starts', header: 'Starts', width: '22%', cell: (s, i) => formula(s, i, 'Starts', 'start_date_expression') },
    { key: 'rule', header: 'Business-day rule', width: '16%', cell: (s, i) => <>{ADJUSTMENT_LABELS[s.business_day_adjustment ?? 'AnyDay']}<DiagnosticBadge pointer={at(i, 'business_day_adjustment')} /></> },
    { key: 'calendar', header: 'Calendar', width: '12%', cell: (s, i) => <>{s.calendar_names?.length ? s.calendar_names.join(', ') : <span className="studio-muted">Default</span>}
      <DiagnosticBadge pointer={at(i, 'calendar_names')} deep /></> },
    { key: 'details', header: 'Details', width: '10%', cell: s => <Button type="button" variant="outline" size="sm" aria-label={'Details of ' + s.name} data-tour={`schedule:${s.name}:details`}
      onClick={() => setPanel(s.name)}>{readOnly ? 'Details' : 'Edit'}</Button> },
  ];

  // The calendar the engine would adjust this schedule's dates by: the ones it names, else the default ones.
  const adjustedBy = (s: ScheduleType) => effectiveCalendar(s.calendar_names, bindings.map(b => ({ name: b.name, body: bodyOf(b.name) })), presentation?.opening?.calendars?.default);
  const previewNote = (s: ScheduleType) => {
    const { missing, source } = adjustedBy(s);
    if (!missing.length && source === 'none' && bindings.length && (s.business_day_adjustment ?? 'AnyDay') !== 'AnyDay')
      return 'These dates are not moved off non-business days: no calendar is named or marked default, so they depend on the calendars chosen when an account opens.';
    return missing.length ? `These dates are not moved off non-business days: ${missing.join(', ')} ${missing.length === 1 ? 'is' : 'are'} not loaded or not bound.`
      : bindings.length ? undefined : 'These dates are not moved off non-business days: no calendar is bound.';
  };
  const open = c.schedule_types.findIndex(s => s.name === panel);
  const shown = open >= 0 ? c.schedule_types[open] : undefined;
  const panelFields = shown && controls(shown, open);

  return <>
    <SectionCard title="Schedule types" tour="schedules"
      summary="When recurring dates fall, and which calendars move them off non-business days.">
      <EditableTable label="Schedule types" wide columns={columns} rows={c.schedule_types} rowKey={(_, i) => String(i)}
        rowTour={s => 'schedule:' + s.name} readOnly={readOnly} empty="No schedules yet." addLabel="Add schedule" addTour="schedules:add"
        onAdd={() => edit(cc => ({ configuration: addSchedule(cc) }))}
        rowMenu={(s, i) => [{ label: 'Delete', disabled: usedBy(s.name).length > 0, reason: 'Used by ' + usedBy(s.name).join(', '),
          onSelect: () => { if (panel === s.name) setPanel(undefined); edit(cc => ({ configuration: removeSchedule(cc, i) })); } }]} />
    </SectionCard>
    <DetailsModal title={panel ? 'Schedule ' + panel : 'Schedule'} open={open >= 0} onClose={() => setPanel(undefined)}>
      {panelFields && <div className="studio-panel-fields">
        <Field title="Frequency">{panelFields.frequency}{shown && frequencyChoice(shown) === 'Monthly' && shown.day_of_month_expression && <span className="studio-muted">{frequencyText(shown)}</span>}</Field>
        <Field title="Every">{panelFields.every}</Field>
        <Field title="Starts">{panelFields.starts}</Field>
        <Field title="Business-day rule">{panelFields.rule}</Field>
        <Field title="Calendars">{panelFields.calendars}</Field>
        <Field title="Ends">{panelFields.end}</Field>
        {panelFields.endDate && <Field title="End date">{panelFields.endDate}</Field>}
        {panelFields.repeats && <Field title="Repeats">{panelFields.repeats}</Field>}
      </div>}
      {shown && <Preview key={shown.name} schedule={shown} calendar={adjustedBy(shown).calendar} note={previewNote(shown)} />}
    </DetailsModal>
    {bound.map(name => <CalendarCard key={name} binding={bindings.find(b => b.name === name)!} props={props} body={bodyOf(name)}
      edited={Boolean(draft?.calendar_edits[name])} reveal={reveal} />)}
    {draft && !readOnly && <AddCalendar props={props} />}
  </>;
}
