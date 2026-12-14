import { useEffect, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import type { AccountApi, CalendarRevision, PublishedAccountType } from '../../account-api';
import { displayModelName } from '../../lib/model-name';
import { Notice, PageTitle } from '../page-chrome';
import { studioCalendarPath } from './studio-paths';

export function latestOf<T extends { number: number }>(list: T[]): T {
  return list.reduce((best, item) => item.number > best.number ? item : best);
}

export function latestTypes(types: PublishedAccountType[]): PublishedAccountType[] {
  const lineages = new Map<string, PublishedAccountType[]>();
  for (const type of types) lineages.set(type.lineage, [...lineages.get(type.lineage) ?? [], type]);
  return [...lineages.values()].map(latestOf);
}

export function CalendarList({ api }: { api: AccountApi }) {
  const [revisions, setRevisions] = useState<CalendarRevision[]>();
  const [types, setTypes] = useState<PublishedAccountType[]>([]);
  const [error, setError] = useState('');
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
  const latestTypeRevisions = latestTypes(types);
  const rows = [...lineages.entries()].map(([lineage, list]) => ({
    latest: latestOf(list), count: list.length,
    usedBy: latestTypeRevisions.filter(type => type.calendars.some(binding => binding.name === lineage))
      .map(type => type.display.account_type.label),
  }));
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
  </>;
}
