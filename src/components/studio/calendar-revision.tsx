import { useEffect, useMemo, useState } from 'react';
import { labelDayButton } from 'react-day-picker';
import { Trash2 } from 'lucide-react';
import type { AccountApi, Diagnostic, HolidaySetSummary, CalendarRevision as CalendarRevisionResource, PublishedAccountType } from '../../account-api';
import { HOLIDAYS_THROUGH_AT_LEAST, dayOf, holidayThrough, holidayYears, isoDay, mergeHolidays, toggleHoliday, weekendDays, type Holiday } from '../../lib/calendar-days';
import { displayModelName } from '../../lib/model-name';
import { Notice, PageTitle } from '../page-chrome';
import { Button } from '../ui/button';
import { Calendar } from '../ui/calendar';
import { useUnsavedGuard } from '../use-unsaved-guard';
import { latestByLineage, latestOf } from '../../lib/revisions';
import { describePublishFailure, PublishErrors } from './publish-failure';
import { studioCalendarPath, studioEditPath } from './studio-paths';

const holidaysOf = (calendar: Record<string, unknown>): Holiday[] =>
  Array.isArray(calendar.holidays) ? calendar.holidays as Holiday[] : [];

const byDate = (a: Holiday, b: Holiday) => a.value < b.value ? -1 : a.value > b.value ? 1 : 0;

function holidaysDiffer(current: Holiday[], stored: Holiday[]): boolean {
  if (current.length !== stored.length) return true;
  const left = [...current].sort(byDate), right = [...stored].sort(byDate);
  return left.some((item, index) => item.value !== right[index].value || item.description !== right[index].description);
}

export function CalendarRevision({ id, api }: { id: string; api: AccountApi }) {
  const [revision, setRevision] = useState<CalendarRevisionResource>();
  const [history, setHistory] = useState<CalendarRevisionResource[]>([]);
  const [types, setTypes] = useState<PublishedAccountType[]>([]);
  const [holidays, setHolidays] = useState<Holiday[]>([]);
  const [error, setError] = useState('');
  const [conflict, setConflict] = useState(false);
  const [diagnostics, setDiagnostics] = useState<Diagnostic[]>([]);
  const [busy, setBusy] = useState(false);
  const [year, setYear] = useState(() => new Date().getFullYear());
  const [month, setMonth] = useState(() => new Date(new Date().getFullYear(), 0, 1));
  const [sets, setSets] = useState<HolidaySetSummary[]>([]);
  const [setId, setSetId] = useState('');
  useEffect(() => {
    let active = true;
    void (async () => {
      const found = await api.getCalendar(id);
      const [lineage, published] = await Promise.all([api.listCalendars(found.lineage), api.listTypes()]);
      if (!active) return;
      setRevision(found);
      setHistory([...lineage].sort((a, b) => a.number - b.number));
      setTypes(published);
      const loaded = holidaysOf(found.calendar);
      const years = holidayYears(loaded);
      const thisYear = new Date().getFullYear();
      const initial = years.some(entry => entry.year === thisYear) ? thisYear : years[0]?.year ?? thisYear;
      setHolidays(loaded);
      setYear(initial);
      setMonth(new Date(initial, 0, 1));
    })().catch(failure => { if (active) setError(String(failure)); });
    return () => { active = false; };
  }, [api, id]);
  useEffect(() => {
    let active = true;
    api.listHolidaySets().then(list => {
      if (!active) return;
      setSets(list);
      setSetId(current => current || list[0]?.id || '');
    }).catch(failure => { if (active) setError(String(failure)); });
    return () => { active = false; };
  }, [api]);
  const body = revision?.calendar;
  const weekend = useMemo(() => body ? weekendDays(body) : [], [body]);
  const stored = useMemo(() => body ? holidaysOf(body) : [], [body]);
  const changed = Boolean(body) && holidaysDiffer(holidays, stored);
  const release = useUnsavedGuard(changed);
  if (!revision || !body) return <>
    <Notice text={error} error />
    {!error && <p role="status">Loading revision…</p>}
  </>;
  const latest = history.length ? latestOf(history) : revision;
  const isLatest = latest.revision === id;
  const name = displayModelName(revision.lineage);
  const years = holidayYears(holidays);
  const yearOptions = years.some(entry => entry.year === year) ? years : [...years, { year, count: 0 }].sort((a, b) => a.year - b.year);
  const shown = holidays.filter(item => item.value.startsWith(year + '-'));
  const lastYear = years.length ? years[years.length - 1].year : undefined;
  const chooseYear = (next: number) => { setYear(next); setMonth(new Date(next, 0, 1)); };
  const addFromSet = async () => {
    setBusy(true); setError('');
    try {
      const set = await api.getHolidaySet(setId, holidayThrough());
      setHolidays(current => mergeHolidays(current, set.holidays));
    } catch (failure) {
      setError(describePublishFailure(failure, 'calendar').message);
    } finally { setBusy(false); }
  };
  const publish = async () => {
    setBusy(true); setError(''); setDiagnostics([]); setConflict(false);
    try {
      const created = await api.publishCalendar({ ...body, holidays }, id);
      release();
      window.location.hash = studioCalendarPath(created.revision);
    } catch (failure) {
      const failed = describePublishFailure(failure, 'calendar');
      setError(failed.message); setDiagnostics(failed.diagnostics); setConflict(failed.conflict);
    } finally { setBusy(false); }
  };
  const older = latestByLineage(types).filter(type => type.calendars.some(binding =>
    binding.name === revision.lineage && binding.revision !== id));
  return <>
    <PageTitle title={name + ' · revision ' + revision.number}>
      <Button onClick={() => void publish()} disabled={!changed || busy}>Publish revision</Button>
    </PageTitle>
    {!isLatest && <p className="notice">
      Revision {latest.number} is the latest. Edit it instead to keep the lineage linear.{' '}
      <a href={studioCalendarPath(latest.revision)}>Open revision {latest.number}</a>
    </p>}
    <PublishErrors error={error} latest={conflict ? latest.revision : undefined} latestPath={studioCalendarPath}
      diagnostics={diagnostics} />
    <div className="calendar-layout">
      <section className="panel">
        <div className="panel-head"><h2>Business calendar</h2></div>
        <div className="calendar-body">
          <Calendar mode="single" month={month}
            onMonthChange={next => { setMonth(next); setYear(next.getFullYear()); }} weekStartsOn={1} fixedWeeks showOutsideDays
            onDayClick={day => setHolidays(current => toggleHoliday(current, isoDay(day)))}
            modifiers={{ holiday: holidays.map(item => dayOf(item.value)), weekend: { dayOfWeek: weekend } }}
            modifiersClassNames={{ holiday: 'calendar-holiday', weekend: 'calendar-weekend' }}
            labels={{ labelDayButton: (date, modifiers, options, dateLib) => {
              const label = labelDayButton(date, modifiers, options, dateLib);
              if (!modifiers.holiday) return label;
              const name = holidays.find(item => item.value === isoDay(date))?.description;
              return label + ', holiday' + (name ? ': ' + name : '');
            } }} />
          <ul className="calendar-legend" aria-label="Legend">
            <li><span className="calendar-key holiday" aria-hidden="true" />Holiday</li>
            <li><span className="calendar-key weekend" aria-hidden="true" />Weekend</li>
          </ul>
        </div>
      </section>
      <section className="panel calendar-details">
        <div className="panel-head"><h2>Holidays</h2>
          <label>Year <select aria-label="Year" value={year} onChange={event => chooseYear(Number(event.target.value))}>
            {yearOptions.map(entry => <option key={entry.year} value={entry.year}>{entry.year} ({entry.count})</option>)}
          </select></label>
        </div>
        {shown.length ? <div className="table-scroll"><table>
          <thead><tr><th>Description</th><th>Date</th><th><span className="sr-only">Remove</span></th></tr></thead>
          <tbody>{shown.map(item => <tr key={item.value}>
            <td><input value={item.description} aria-label={'Description for ' + item.value}
              onChange={event => setHolidays(current => current.map(entry =>
                entry.value === item.value ? { ...entry, description: event.target.value } : entry))} /></td>
            <td className="date-text">{item.value}</td>
            <td><Button type="button" variant="ghost" size="icon" aria-label={'Remove ' + item.value}
              onClick={() => setHolidays(current => current.filter(entry => entry.value !== item.value))}>
              <Trash2 size={16} aria-hidden="true" /></Button></td>
          </tr>)}</tbody>
        </table></div> : <p className="empty">No holidays. Click a day to add one.</p>}
        <dl className="panel-body facts">
          <dt>Default calendar</dt><dd>{body.is_default ? 'Yes' : 'No'}</dd>
          <dt>Holidays</dt><dd>{holidays.length}{years.length ? ', ' + years[0].year + '–' + lastYear : ''}</dd>
        </dl>
        {lastYear !== undefined && lastYear < HOLIDAYS_THROUGH_AT_LEAST &&
          <p className="panel-body empty">Holidays end in {lastYear}. Add a holiday set to extend them.</p>}
        <div className="panel-body">
          <label>Add holidays from a set <select aria-label="Holiday set" value={setId} onChange={event => setSetId(event.target.value)}>
            {sets.map(set => <option key={set.id} value={set.id}>{set.label}</option>)}
          </select></label>{' '}
          <Button type="button" variant="outline" onClick={() => void addFromSet()} disabled={!setId || busy}>Add holidays</Button>
        </div>
      </section>
    </div>
    {isLatest && <section className="panel">
      <div className="panel-head"><h2>Account Types on an older revision</h2></div>
      {older.length ? <ul className="panel-body">{older.map(type => <li key={type.product_revision}>
        {type.display.account_type.label} binds revision {type.calendars.find(binding => binding.name === revision.lineage)?.number}{' '}
        <a href={studioEditPath(type.product_revision, id)}>Use in a new Account Type revision</a>
      </li>)}</ul>
        : <p className="empty">Every Account Type that uses this calendar binds this revision.</p>}
    </section>}
  </>;
}
