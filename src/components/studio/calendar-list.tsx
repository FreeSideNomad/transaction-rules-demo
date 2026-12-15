import { useEffect, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import type { AccountApi, CalendarRevision, Diagnostic, HolidaySetSummary, PublishedAccountType } from '../../account-api';
import { holidayThrough } from '../../lib/calendar-days';
import { displayModelName } from '../../lib/model-name';
import { latestByLineage, latestOf } from '../../lib/revisions';
import { Notice, PageTitle } from '../page-chrome';
import { Button } from '../ui/button';
import { describePublishFailure, PublishErrors } from './publish-failure';
import { studioCalendarPath } from './studio-paths';

export function CalendarList({ api }: { api: AccountApi }) {
  const [revisions, setRevisions] = useState<CalendarRevision[]>();
  const [types, setTypes] = useState<PublishedAccountType[]>([]);
  const [error, setError] = useState('');
  const [sets, setSets] = useState<HolidaySetSummary[]>([]);
  const [setId, setSetId] = useState('');
  const [name, setName] = useState('');
  const [isDefault, setIsDefault] = useState(false);
  const [busy, setBusy] = useState(false);
  const [createError, setCreateError] = useState('');
  const [diagnostics, setDiagnostics] = useState<Diagnostic[]>([]);
  useEffect(() => {
    let active = true;
    api.listHolidaySets().then(list => {
      if (!active) return;
      setSets(list);
      setSetId(current => current || list[0]?.id || '');
    }).catch(failure => { if (active) setError(String(failure)); });
    return () => { active = false; };
  }, [api]);
  useEffect(() => {
    let active = true;
    void Promise.all([api.listCalendars(), api.listTypes()]).then(([calendars, published]) => {
      if (!active) return;
      setRevisions(calendars);
      setTypes(published);
    }).catch(failure => { if (active) setError(String(failure)); });
    return () => { active = false; };
  }, [api]);
  const lineages = new Map<string, CalendarRevision[]>();
  for (const revision of revisions ?? []) lineages.set(revision.lineage, [...lineages.get(revision.lineage) ?? [], revision]);
  const latestTypeRevisions = latestByLineage(types);
  const rows = [...lineages.entries()].map(([lineage, list]) => ({
    latest: latestOf(list), count: list.length,
    usedBy: latestTypeRevisions.filter(type => type.calendars.some(binding => binding.name === lineage))
      .map(type => type.display.account_type.label),
  }));
  const create = async () => {
    setBusy(true); setCreateError(''); setDiagnostics([]);
    try {
      const set = await api.getHolidaySet(setId, holidayThrough());
      const created = await api.publishCalendar({
        name: name.trim(), is_default: isDefault,
        ...(set.weekends !== undefined && { weekends: set.weekends }),
        holidays: set.holidays,
      });
      window.location.hash = studioCalendarPath(created.revision);
    } catch (failure) {
      const failed = describePublishFailure(failure, 'calendar');
      setCreateError(failed.message); setDiagnostics(failed.diagnostics);
    } finally { setBusy(false); }
  };
  return <>
    <PageTitle title="Calendars"
      description="Holiday calendars are shared, versioned, and bound into Account Type revisions." />
    <Notice text={error} error />
    <section className="panel">
      {!revisions ? (error ? null : <p className="empty" role="status">Loading calendars…</p>)
        : rows.length ? <div className="table-scroll"><table>
          <thead><tr><th>Calendar</th><th>Latest</th><th className="numeric">Revisions</th><th>Used by</th></tr></thead>
          <tbody>{rows.map(row => <tr key={row.latest.lineage}>
            <td><a className="row-link" href={studioCalendarPath(row.latest.revision)}>
              {displayModelName(row.latest.lineage)} <ArrowRight size={16} aria-hidden="true" /></a></td>
            <td>revision {row.latest.number}</td>
            <td className="numeric">{row.count}</td>
            <td>{row.usedBy.length ? row.usedBy.join(', ') : '—'}</td>
          </tr>)}</tbody>
        </table></div> : <p className="empty">No calendars are published yet.</p>}
    </section>
    <section className="panel">
      <div className="panel-head"><h2>New calendar</h2></div>
      <div className="panel-body">
        <PublishErrors error={createError} diagnostics={diagnostics} />
        <label>Name <input aria-label="Calendar name" value={name} onChange={event => setName(event.target.value)} /></label>{' '}
        <label>Holiday set <select aria-label="Holiday set" value={setId} onChange={event => setSetId(event.target.value)}>
          {sets.map(set => <option key={set.id} value={set.id}>{set.label}</option>)}
        </select></label>{' '}
        <label><input type="checkbox" checked={isDefault} onChange={event => setIsDefault(event.target.checked)} /> Default calendar</label>{' '}
        <Button type="button" onClick={() => void create()} disabled={!name.trim() || !setId || busy}>Create calendar</Button>
      </div>
    </section>
  </>;
}
