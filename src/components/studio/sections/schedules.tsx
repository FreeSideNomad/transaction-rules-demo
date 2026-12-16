import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Plus } from 'lucide-react';
import type { CalendarRevision } from '../../../account-api';
import { ADJUSTMENTS, ADJUSTMENT_LABELS, type Adjustment, type EndType, type Frequency, type ScheduleType } from '../../../lib/configuration-doc';
import { addSchedule, calendarChoices, removeSchedule, toggleCalendar, updateSchedule } from '../../../lib/configuration-edit';
import { rename } from '../../../lib/configuration-rename';
import { isoDay, toggleHoliday, weekendDays, type Holiday } from '../../../lib/calendar-days';
import { scheduleDates, type PreviewCalendar } from '../../../lib/schedule-preview';
import type { Draft } from '../../../lib/studio-drafts';
import { Button } from '../../ui/button';
import { useDiagnostics } from '../diagnostics-context';
import { MonthGrid } from '../month-grid';
import { DiagnosticBadge, EditableTable, InlineName, SectionCard, SidePanel, TextCell, type Column } from '../ui';
import type { SectionProps } from './types';

const FREQUENCIES: [Frequency, string][] = [['Daily', 'Daily'], ['Monthly', 'Monthly'], ['MonthEnd', 'Month end']];
const END_TYPES: [EndType, string][] = [['NoEnd', 'No end'], ['EndDate', 'End date'], ['EndRepeats', 'Number of repeats']];

const holidaysOf = (body: Record<string, unknown>): Holiday[] => Array.isArray(body.holidays) ? body.holidays as Holiday[] : [];
/** Holidays added, removed or re-described in `edited` compared with `base`. */
function changeCount(edited: Holiday[], base: Holiday[]): number {
  const left = new Map(base.map(h => [h.value, h.description]));
  let count = 0;
  for (const h of edited) { if (left.get(h.value) !== h.description) count += 1; left.delete(h.value); }
  return count + left.size;
}

function Pick({ label, value, options, onChange, disabled, pointer }:
  { label: string; value: string; options: [string, string][]; onChange: (v: string) => void; disabled?: boolean; pointer?: string }) {
  const { props } = useDiagnostics(pointer);
  return <>
    <select aria-label={label} value={value} disabled={disabled} {...props} onChange={event => onChange(event.target.value)}>
      {options.map(([v, text]) => <option key={v} value={v}>{text}</option>)}
    </select>
    {pointer && <DiagnosticBadge pointer={pointer} />}
  </>;
}

function Field({ title, children }: { title: string; children: ReactNode }) {
  return <div className="studio-field"><span className="studio-field-label">{title}</span>{children}</div>;
}

function Preview({ schedule, calendar }: { schedule: ScheduleType; calendar?: PreviewCalendar }) {
  const today = isoDay(new Date());
  const dates = scheduleDates(schedule, today, 6, calendar);
  const unmoved = scheduleDates({ ...schedule, business_day_adjustment: undefined }, today, 6);
  return <div className="studio-preview-row" data-tour={`schedule:${schedule.name}:preview`}>
    <h3>Next dates of {schedule.name}</h3>
    {dates
      ? <ul className="studio-dates">{dates.map((item, i) => <li key={i} className={item.moved ? 'moved' : undefined}
        title={item.moved ? 'Moved from ' + unmoved?.[i]?.date : undefined}>{item.moved && '↷ '}{item.date}</li>)}</ul>
      : <p className="studio-muted">Dates depend on an account value; open an account to see them.</p>}
  </div>;
}

type CardProps = { binding: Draft['bindings'][number]; props: SectionProps; body?: Record<string, unknown>; edited: boolean };

function CalendarCard({ binding, props, body, edited }: CardProps) {
  const { api, draft, updateDraft, calendars, readOnly } = props;
  const [revisions, setRevisions] = useState<CalendarRevision[]>([]);
  const [open, setOpen] = useState(false);
  const [month, setMonth] = useState(() => isoDay(new Date()).slice(0, 7));
  const name = binding.name;
  useEffect(() => {
    let active = true;
    api.listCalendars(name).then(list => { if (active) setRevisions([...list].sort((a, b) => b.number - a.number)); }, () => undefined);
    return () => { active = false; };
  }, [api, name]);

  const edit = draft?.calendar_edits[name];
  const base = calendars[binding.revision];
  const holidays = body ? holidaysOf(body) : [];
  const changes = edit ? changeCount(holidays, base ? holidaysOf(base.calendar) : []) : 0;
  const mutate = (change: (current: Holiday[]) => Holiday[]) => updateDraft?.(d => {
    const existing = d.calendar_edits[name];
    const bound = d.bindings.find(b => b.name === name);
    const source = existing?.calendar ?? calendars[bound?.revision ?? '']?.calendar;
    if (!source || !bound) return d;
    const next = change(holidaysOf(source));
    const baseBody = calendars[bound.revision]?.calendar;
    const { [name]: _dropped, ...others } = d.calendar_edits;
    // Putting every holiday back drops the edit, so nothing publishes for no change.
    if (baseBody && existing && existing.base_revision !== '' && changeCount(next, holidaysOf(baseBody)) === 0) return { ...d, calendar_edits: others };
    return { ...d, calendar_edits: { ...d.calendar_edits, [name]: { base_revision: existing?.base_revision ?? bound.revision, calendar: { ...source, holidays: next } } } };
  });
  const pick = (revision: string) => {
    if (revision === binding.revision) return;
    if (edit && !confirm('Changing the revision drops the holiday edits made to ' + name + ' in this draft. Continue?')) return;
    updateDraft?.(d => {
      const { [name]: _dropped, ...others } = d.calendar_edits;
      return { ...d, bindings: d.bindings.map(b => b.name === name ? { ...b, revision } : b), calendar_edits: others };
    });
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
    ? `New calendar · ${holidays.length} holiday${holidays.length === 1 ? '' : 's'} · publishes as revision 1`
    : <>Bound: revision {number ?? '…'}{edited && <> · edited in this draft ({changes} change{changes === 1 ? '' : 's'}){number !== undefined && <> · publishes as revision {number + 1}</>}</>}</>;
  const known = revisions.some(r => r.revision === binding.revision);
  return <SectionCard title={'Calendar ' + name} tour={`calendar:${name}`} summary={summary} actions={<>
    {!readOnly && <Pick label={'Revision of ' + name} value={binding.revision} disabled={!known}
      options={known ? revisions.map(r => [r.revision, 'Revision ' + r.number]) : [[binding.revision, 'Revision ' + (number ?? 'new')]]}
      onChange={pick} />}
    <Button type="button" variant="outline" size="sm" data-tour={`calendar:${name}:edit`} disabled={!body}
      onClick={() => setOpen(value => !value)}>{open ? 'Done' : readOnly ? 'View holidays' : 'Edit holidays'}</Button>
  </>}>
    {open && body && <div className="studio-cal-body">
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
      <select aria-label="Calendar to bind" value={choice} onChange={event => setChoice(event.target.value)}>
        <option value="">Choose a calendar…</option>
        {latest.map(r => <option key={r.lineage} value={r.lineage}>{r.lineage}</option>)}
      </select>
      <Button type="button" variant="outline" disabled={!choice} onClick={bind}><Plus />Bind calendar</Button>
      <input aria-label="New calendar name" className="mono" value={typed} placeholder="new_calendar" aria-invalid={problem ? true : undefined}
        onChange={event => { setTyped(event.target.value); setProblem(undefined); }}
        onKeyDown={event => { if (event.key === 'Enter' && !event.nativeEvent.isComposing) { event.preventDefault(); create(); } }} />
      <Button type="button" variant="outline" onClick={create}><Plus />Create calendar</Button>
      {problem && <small className="field-error" role="alert">{problem}</small>}
    </div>
  </SectionCard>;
}

export function SchedulesSection(props: SectionProps) {
  const { configuration: c, presentation, readOnly, edit, draft, calendars } = props;
  const [panel, setPanel] = useState<string>();
  const [selected, setSelected] = useState<string>();
  const bound = draft?.bindings.map(b => b.name) ?? [];
  const bodyOf = (name: string) => {
    const binding = draft?.bindings.find(b => b.name === name);
    return binding ? draft?.calendar_edits[name]?.calendar ?? calendars[binding.revision]?.calendar : undefined;
  };
  const patch = (index: number, change: Partial<ScheduleType>) => edit(cc => ({ configuration: updateSchedule(cc, index, change) }));
  const renameSchedule = (from: string) => (to: string) => {
    const attempt = rename(c, presentation, 'schedule_type', from, to);
    if ('problem' in attempt) return attempt.problem;
    edit((cc, p) => { const next = rename(cc, p, 'schedule_type', from, to); return 'problem' in next ? { configuration: cc, presentation: p } : next; });
    if (panel === from) setPanel(to);
    if (selected === from) setSelected(to);
    return undefined;
  };
  const usedBy = (name: string) => [
    ...c.scheduled_transactions.filter(t => t.schedule === name).map(t => t.name),
    ...(c.instalment?.schedule === name ? ['the instalment'] : []),
  ];

  // The editable parts of a schedule, as table cells and again in the side panel; `label` names each control.
  const controls = (s: ScheduleType, i: number, label: (field: string) => string) => {
    const where = `/configuration/schedule_types/${i}`;
    const text = (field: string, member: keyof ScheduleType, value: string | null | undefined) =>
      <TextCell label={label(field)} mono value={value ?? ''} readOnly={readOnly} pointer={`${where}/${member}`}
        onCommit={next => patch(i, { [member]: next })} />;
    const choices = calendarChoices(c, bound, s);
    const chosen = s.calendar_names ?? [];
    return {
      frequency: <Pick label={label('Frequency')} value={s.frequency} options={FREQUENCIES} disabled={readOnly}
        pointer={`${where}/frequency`} onChange={v => patch(i, { frequency: v as Frequency })} />,
      every: text('Every', 'interval_expression', s.interval_expression),
      starts: text('Starts', 'start_date_expression', s.start_date_expression),
      rule: <Pick label={label('Business-day rule')} value={s.business_day_adjustment ?? 'AnyDay'} disabled={readOnly}
        options={ADJUSTMENTS.map(a => [a, ADJUSTMENT_LABELS[a]])} pointer={`${where}/business_day_adjustment`}
        onChange={v => patch(i, { business_day_adjustment: v === 'AnyDay' ? undefined : v as Adjustment })} />,
      calendars: choices.length === 0 ? <span className="studio-muted">None bound</span>
        : <div className="studio-cals">{choices.map(name => <label key={name}>
          <input type="checkbox" checked={chosen.includes(name)} disabled={readOnly} aria-label={label('Calendar ' + name)}
            onChange={event => edit(cc => ({ configuration: toggleCalendar(cc, i, name, event.target.checked) }))} />{name}
          {chosen.includes(name) && <DiagnosticBadge pointer={`${where}/calendar_names/${chosen.indexOf(name)}`} />}</label>)}</div>,
      end: <Pick label={label('End')} value={s.end_type} options={END_TYPES} disabled={readOnly}
        pointer={`${where}/end_type`} onChange={v => patch(i, { end_type: v as EndType })} />,
      endDate: s.end_type === 'EndDate' ? text('End date', 'end_date_expression', s.end_date_expression) : undefined,
      repeats: s.end_type === 'EndRepeats' ? text('Repeats', 'number_of_repeats_expression', s.number_of_repeats_expression) : undefined,
    };
  };

  const columns: Column<ScheduleType>[] = [
    { key: 'name', header: 'Name', width: '15%', cell: s => <InlineName label={s.name} value={s.name} readOnly={readOnly} onRename={renameSchedule(s.name)} /> },
    { key: 'frequency', header: 'Frequency', width: '11%', cell: (s, i) => controls(s, i, f => `${f} of ${s.name}`).frequency },
    { key: 'every', header: 'Every', width: '8%', cell: (s, i) => controls(s, i, f => `${f} of ${s.name}`).every },
    { key: 'starts', header: 'Starts', width: '16%', cell: (s, i) => controls(s, i, f => `${f} of ${s.name}`).starts },
    { key: 'rule', header: 'Business-day rule', width: '18%', cell: (s, i) => controls(s, i, f => `${f} of ${s.name}`).rule },
    { key: 'calendar', header: 'Calendar', width: '20%', cell: (s, i) => controls(s, i, f => `${f} for ${s.name}`).calendars },
    { key: 'details', header: 'Details', width: '10%', cell: s => <Button type="button" variant="outline" size="sm" aria-label={'Details of ' + s.name}
      onClick={() => { setPanel(s.name); setSelected(s.name); }}>Details</Button> },
  ];

  const shown = c.schedule_types.find(s => s.name === selected) ?? c.schedule_types[0];
  const calendarFor = (s: ScheduleType): PreviewCalendar | undefined => {
    const body = (s.calendar_names ?? []).map(bodyOf).find(Boolean);
    return body && { holidays: holidaysOf(body), weekends: weekendDays(body) };
  };
  const open = c.schedule_types.findIndex(s => s.name === panel);
  const panelFields = open >= 0 && controls(c.schedule_types[open], open, f => f);

  return <>
    <SectionCard title="Schedule types" tour="schedules"
      summary="When recurring dates fall, and which calendars move them off non-business days.">
      <EditableTable label="Schedule types" columns={columns} rows={c.schedule_types} rowKey={(_, i) => String(i)}
        rowTour={s => 'schedule:' + s.name} readOnly={readOnly} empty="No schedules yet." addLabel="Add schedule"
        onAdd={() => edit(cc => ({ configuration: addSchedule(cc) }))}
        rowMenu={(s, i) => [{ label: 'Delete', disabled: usedBy(s.name).length > 0, reason: 'Used by ' + usedBy(s.name).join(', '),
          onSelect: () => { if (panel === s.name) setPanel(undefined); edit(cc => ({ configuration: removeSchedule(cc, i) })); } }]} />
      {shown && <Preview schedule={shown} calendar={calendarFor(shown)} />}
    </SectionCard>
    <SidePanel title={panel ? 'Schedule ' + panel : 'Schedule'} open={open >= 0} onClose={() => setPanel(undefined)}>
      {panelFields && <div className="studio-panel-fields">
        <Field title="Frequency">{panelFields.frequency}</Field>
        <Field title="Every">{panelFields.every}</Field>
        <Field title="Starts">{panelFields.starts}</Field>
        <Field title="Business-day rule">{panelFields.rule}</Field>
        <Field title="Calendars">{panelFields.calendars}</Field>
        <Field title="Ends">{panelFields.end}</Field>
        {panelFields.endDate && <Field title="End date">{panelFields.endDate}</Field>}
        {panelFields.repeats && <Field title="Repeats">{panelFields.repeats}</Field>}
      </div>}
    </SidePanel>
    {draft && bound.map(name => <CalendarCard key={name} binding={draft.bindings.find(b => b.name === name)!} props={props} body={bodyOf(name)}
      edited={Boolean(draft.calendar_edits[name])} />)}
    {draft && !readOnly && <AddCalendar props={props} />}
  </>;
}
