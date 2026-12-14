import { useEffect, useMemo, useState } from 'react';
import { Trash2 } from 'lucide-react';
import type { AccountApi, CalendarRevision as CalendarRevisionResource, PublishedAccountType } from '../../account-api';
import { dayOf, isoDay, toggleHoliday, weekendDays, type Holiday } from '../../lib/calendar-days';
import { displayModelName } from '../../lib/model-name';
import { Notice, PageTitle } from '../page-chrome';
import { Button } from '../ui/button';
import { Calendar } from '../ui/calendar';
import { latestOf, latestTypes } from './calendar-list';
import { describePublishFailure } from './publish-failure';
import { studioCalendarPath, studioEditPath } from './studio-paths';

const holidaysOf = (calendar: Record<string, unknown>): Holiday[] =>
  Array.isArray(calendar.holidays) ? calendar.holidays as Holiday[] : [];

export function CalendarRevision({ id, api }: { id: string; api: AccountApi }) {
  const [revision, setRevision] = useState<CalendarRevisionResource>();
  const [history, setHistory] = useState<CalendarRevisionResource[]>([]);
  const [types, setTypes] = useState<PublishedAccountType[]>([]);
  const [holidays, setHolidays] = useState<Holiday[]>([]);
  const [error, setError] = useState('');
  const [conflict, setConflict] = useState(false);
  const [diagnostics, setDiagnostics] = useState<{ path: string; message: string }[]>([]);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let active = true;
    void (async () => {
      const found = await api.getCalendar(id);
      const [lineage, published] = await Promise.all([api.listCalendars(found.lineage), api.listTypes()]);
      if (!active) return;
      setRevision(found);
      setHistory([...lineage].sort((a, b) => a.number - b.number));
      setTypes(published);
      setHolidays(holidaysOf(found.calendar));
    })().catch(failure => { if (active) setError(String(failure)); });
    return () => { active = false; };
  }, [api, id]);
  const body = revision?.calendar;
  const weekend = useMemo(() => body ? weekendDays(body) : [], [body]);
  if (!revision || !body) return <>
    <Notice text={error} error />
    {!error && <p role="status">Loading revision…</p>}
  </>;
  const latest = history.length ? latestOf(history) : revision;
  const isLatest = latest.revision === id;
  const stored = holidaysOf(body);
  const changed = JSON.stringify(holidays) !== JSON.stringify(stored);
  const name = displayModelName(revision.lineage);
  const first = holidays[0]?.value;
  const publish = async () => {
    setBusy(true); setError(''); setDiagnostics([]); setConflict(false);
    try {
      const created = await api.publishCalendar({ ...body, holidays }, id);
      window.location.hash = studioCalendarPath(created.revision);
    } catch (failure) {
      const failed = describePublishFailure(failure);
      setError(failed.message); setDiagnostics(failed.diagnostics); setConflict(failed.conflict);
    } finally { setBusy(false); }
  };
  const older = latestTypes(types).filter(type => type.calendars.some(binding =>
    binding.name === revision.lineage && binding.revision !== id));
  return <>
    <PageTitle title={name + ' · revision ' + revision.number}>
      <Button onClick={() => void publish()} disabled={!changed || busy}>Publish revision</Button>
    </PageTitle>
    {!isLatest && <p className="notice">
      Revision {latest.number} is the latest. Edit it instead to keep the lineage linear.{' '}
      <a href={studioCalendarPath(latest.revision)}>Open revision {latest.number}</a>
    </p>}
    {error && <div role="alert" className="notice error"><span>{error}{conflict && <>{' '}
      <a href={studioCalendarPath(latest.revision)}>Open the latest revision</a></>}</span></div>}
    {diagnostics.length > 0 && <div role="alert" className="notice error"><ul>
      {diagnostics.map((item, index) => <li key={index}><code>{item.path}</code> {item.message}</li>)}
    </ul></div>}
    <div className="calendar-layout">
      <section className="panel">
        <div className="panel-head"><h2>Business calendar</h2></div>
        <div className="calendar-body">
          <Calendar mode="single" defaultMonth={first ? dayOf(first) : new Date()} weekStartsOn={1} fixedWeeks showOutsideDays
            onDayClick={day => setHolidays(current => toggleHoliday(current, isoDay(day)))}
            modifiers={{ holiday: holidays.map(item => dayOf(item.value)), weekend: { dayOfWeek: weekend } }}
            modifiersClassNames={{ holiday: 'calendar-holiday', weekend: 'calendar-weekend' }} />
        </div>
      </section>
      <section className="panel calendar-details">
        <div className="panel-head"><h2>Holidays</h2></div>
        {holidays.length ? <div className="table-scroll"><table>
          <thead><tr><th>Description</th><th>Date</th><th><span className="sr-only">Remove</span></th></tr></thead>
          <tbody>{holidays.map(item => <tr key={item.value}>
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
        </dl>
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
