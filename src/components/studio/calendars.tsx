import { requestFailure } from '../../lib/request-failure';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { AccountApi, CalendarRevision, PublishedAccountType } from '../../account-api';
import { holidayYears, isoDay, weekendDays } from '../../lib/calendar-days';
import { displayModelName } from '../../lib/model-name';
import { latestByLineage, latestOf } from '../../lib/revisions';
import { bindRevision, holidaysOf } from '../../lib/studio-calendar-edits';
import { Notice, PageTitle } from '../page-chrome';
import { Button } from '../ui/button';
import { draftStore } from './drafts-context';
import { draftSession } from './draft-session';
import { openEditDraft } from './edit-draft';
import { MonthGrid } from './month-grid';
import { studioPaths } from './studio-routes';

const typeLabel = (type: PublishedAccountType) => type.display.account_type.label || type.lineage;
/** The latest revision of each Account Type that binds a revision of this calendar lineage. */
const boundTypes = (types: PublishedAccountType[], lineage: string) =>
  latestByLineage(types).filter(type => type.calendars.some(binding => binding.name === lineage));

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const inWords = (days: number[]) => {
  const names = [...days].sort((a, b) => (a + 6) % 7 - (b + 6) % 7).map(day => DAY_NAMES[day]);
  return names.length === 0 ? 'none' : names.length === 1 ? names[0] : names.slice(0, -1).join(', ') + ' and ' + names[names.length - 1];
};

export function CalendarCatalog({ api }: { api: AccountApi }) {
  const [calendars, setCalendars] = useState<CalendarRevision[]>();
  const [types, setTypes] = useState<PublishedAccountType[]>([]);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    void Promise.all([api.listCalendars(), api.listTypes()]).then(([found, published]) => {
      if (!active) return;
      setCalendars(found);
      setTypes(published);
    }).catch(failure => { if (active) setError(requestFailure(failure)); });
    return () => { active = false; };
  }, [api]);
  const rows = latestByLineage(calendars ?? []);
  return <>
    <PageTitle title="Calendars"
      description="Holiday calendars are shared, versioned, and bound into Account Type revisions. Change one in a draft of an Account Type that uses it." />
    <Notice text={error} error />
    <section className="panel" aria-labelledby="calendars-published">
      <div className="catalog-heading"><h2 id="calendars-published">Published</h2></div>
      {!calendars ? (error ? null : <p className="empty" role="status">Loading calendars…</p>)
        : rows.length ? <div className="table-scroll"><table className="studio-table" aria-label="Calendars">
          <thead><tr><th>Calendar</th><th>Latest revision</th><th className="numeric">Holidays</th><th>Used by</th></tr></thead>
          <tbody>{rows.map(latest => {
            const used = boundTypes(types, latest.lineage);
            return <tr key={latest.lineage} data-tour={`studio:calendar:${latest.lineage}`}>
              <td><a className="row-link" href={studioPaths.calendar(latest.revision)}>{displayModelName(latest.lineage)}</a>
                <small className="lineage-name mono">{latest.lineage}</small></td>
              <td>revision {latest.number}</td>
              <td className="numeric">{holidaysOf(latest.calendar).length}</td>
              <td>{used.length ? <span className="catalog-modes">{used.map(type =>
                <a key={type.lineage} href={studioPaths.revision(type.product_revision)}>{typeLabel(type)}</a>)}</span> : '—'}</td>
            </tr>;
          })}</tbody>
        </table></div> : <p className="empty">No calendars are published yet.</p>}
    </section>
  </>;
}

export function CalendarPage({ api, id }: { api: AccountApi; id: string }) {
  const [revision, setRevision] = useState<CalendarRevision>();
  const [history, setHistory] = useState<CalendarRevision[]>([]);
  const [types, setTypes] = useState<PublishedAccountType[]>([]);
  const [error, setError] = useState('');
  const [year, setYear] = useState<number>();
  const [month, setMonth] = useState('');
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useEffect(() => {
    let active = true;
    void (async () => {
      const found = await api.getCalendar(id);
      const [lineage, published] = await Promise.all([api.listCalendars(found.lineage), api.listTypes()]);
      if (!active) return;
      const years = holidayYears(holidaysOf(found.calendar));
      const thisYear = new Date().getFullYear();
      const initial = years.some(entry => entry.year === thisYear) ? thisYear : years[0]?.year ?? thisYear;
      setRevision(found); setHistory(lineage); setTypes(published);
      setYear(initial); setMonth(initial + '-01');
    })().catch(failure => { if (active) setError(requestFailure(failure)); });
    return () => { active = false; };
  }, [api, id]);
  const holidays = useMemo(() => revision ? holidaysOf(revision.calendar) : [], [revision]);
  const months = useMemo(() => {
    const now = new Date();
    const around = Array.from({ length: 24 }, (_, i) => isoDay(new Date(now.getFullYear(), now.getMonth() - 12 + i, 1)).slice(0, 7));
    return [...new Set([...around, ...holidays.map(h => h.value.slice(0, 7)), month].filter(Boolean))].sort();
  }, [holidays, month]);
  if (!revision || year === undefined) return <>
    <Notice text={error} error />
    {!error ? <p role="status">Loading revision…</p> : <a href={studioPaths.calendars}>Back to Calendars</a>}
  </>;
  const latest = history.length ? latestOf(history) : revision;
  const years = holidayYears(holidays);
  const yearOptions = years.some(entry => entry.year === year) ? years : [...years, { year, count: 0 }].sort((a, b) => a.year - b.year);
  const inYear = holidays.filter(holiday => holiday.value.startsWith(year + '-'));
  const used = boundTypes(types, revision.lineage);
  const name = displayModelName(revision.lineage);
  const chooseYear = (next: number) => { setYear(next); setMonth(next + '-01'); };

  const edit = async (type: PublishedAccountType) => {
    const started = window.location.hash;
    const here = () => mounted.current && window.location.hash === started;
    try {
      const draft = await openEditDraft(api, type.product_revision, here);
      if (!draft || !here()) return;
      // A draft being published cannot change: what is written now would be lost when the publish ends.
      if (draftSession.isPublishing(draft.id)) { setError(`The draft of ${typeLabel(type)} is being published. Try again when it has finished.`); return; }
      const bound = bindRevision(draft, revision, hasEdits => confirm(
        `This draft of ${typeLabel(type)} binds another revision of ${revision.lineage}. Bind revision ${revision.number} instead?`
        + (hasEdits ? ` The changes in this draft for ${revision.lineage} will be discarded.` : '')));
      if (bound !== draft) draftStore.save(bound);
      setError('');
      window.location.hash = studioPaths.draft(draft.id, 'schedules');
    } catch (failure) { if (here()) setError(`The draft of ${typeLabel(type)} could not be opened. ${requestFailure(failure)}`); }
  };

  return <>
    <PageTitle title={name + ' · revision ' + revision.number}
      description="Calendars are changed inside a draft of an Account Type and published with it.">
      <Button asChild variant="outline" size="sm"><a href={studioPaths.calendars}>All calendars</a></Button>
    </PageTitle>
    {revision.revision !== latest.revision && <p className="notice">Revision {latest.number} is the latest.{' '}
      <a href={studioPaths.calendar(latest.revision)}>Open revision {latest.number}</a></p>}
    <Notice text={error} error />
    <section className="panel" aria-labelledby="calendar-days">
      <div className="catalog-heading"><h2 id="calendar-days">Days</h2></div>
      <div className="studio-cal-body">
        <div className="studio-month">
          <select aria-label="Month" value={month} onChange={event => { setMonth(event.target.value); setYear(Number(event.target.value.slice(0, 4))); }}>
            {months.map(m => <option key={m} value={m}>{m}</option>)}
          </select>
          <MonthGrid month={month} holidays={holidays} weekends={weekendDays(revision.calendar)} readOnly tourPrefix={`calendar:${revision.lineage}`} onToggle={() => undefined} />
          <p className="empty">Weekend: {inWords(weekendDays(revision.calendar))}</p>
          <p className="empty">Default calendar: {revision.calendar.is_default === true ? 'Yes' : 'No'}</p>
        </div>
        <div className="studio-holidays">
          <label>Year <select aria-label="Year" value={year} onChange={event => chooseYear(Number(event.target.value))}>
            {yearOptions.map(entry => <option key={entry.year} value={entry.year}>{entry.year}</option>)}
          </select></label>
          {inYear.length ? <table className="studio-table" aria-label={`Holidays in ${year}`}>
            <thead><tr><th>Date</th><th>Description</th></tr></thead>
            <tbody>{inYear.map(holiday => <tr key={holiday.value}>
              <td className="mono">{holiday.value}</td><td>{holiday.description}</td></tr>)}</tbody>
          </table> : <p className="empty">No holidays in {year}.</p>}
        </div>
      </div>
    </section>
    <section className="panel" aria-labelledby="calendar-used">
      <div className="catalog-heading"><h2 id="calendar-used">Used by</h2></div>
      {used.length ? <ul className="studio-calendar-uses">{used.map(type => {
        const bound = type.calendars.find(binding => binding.name === revision.lineage);
        return <li key={type.lineage}>
          <a href={studioPaths.revision(type.product_revision)}>{typeLabel(type)}</a>
          <small>binds revision {bound?.number}</small>
          <Button type="button" variant="outline" size="sm" data-tour={`studio:calendar-edit:${type.lineage}`}
            onClick={() => void edit(type)}>Edit in a draft of {typeLabel(type)}</Button>
        </li>;
      })}</ul> : <p className="empty">No Account Type uses this calendar. To use it, open a draft of an Account Type, go to Schedules and add the calendar.</p>}
    </section>
  </>;
}
