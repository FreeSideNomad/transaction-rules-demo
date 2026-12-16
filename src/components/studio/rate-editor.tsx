import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import type { AccountApi, Diagnostic, PublishedAccountType } from '../../account-api';
import { same } from '../../lib/presentation-doc';
import { changedTables, collapseFieldProblems, fromRateTables, isRealDate, rateProblems, toRateTables, type RateTable, type RateVersion, type TierRow } from '../../lib/rate-tables';
import { displayModelName } from '../../lib/model-name';
import { Notice, PageTitle } from '../page-chrome';
import { Button } from '../ui/button';
import { useUnsavedGuard } from '../use-unsaved-guard';
import { studioRevisionPath } from './studio-paths';
import { describePublishFailure, latestRevisionOf, PublishErrors } from './publish-failure';

export function RateEditor({ revision, api }: { revision: string; api: AccountApi }) {
  const [base, setBase] = useState<PublishedAccountType>();
  const [tables, setTables] = useState<RateTable[]>([]);
  const [userNote, setUserNote] = useState('');
  const [noteEdited, setNoteEdited] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [loadError, setLoadError] = useState('');
  const [diagnostics, setDiagnostics] = useState<Diagnostic[]>([]);
  const [latest, setLatest] = useState<string>();
  useEffect(() => {
    let active = true;
    api.getType(revision).then(found => {
      if (!active) return;
      setBase(found);
      setTables(toRateTables(found.configuration.rates));
    }).catch(failure => { if (active) setLoadError(String(failure)); });
    return () => { active = false; };
  }, [api, revision]);

  const problems = useMemo(() => rateProblems(tables), [tables]);
  // Conversion needs valid decimals, so it only runs once there are no problems.
  const rates = useMemo(() => problems.length ? undefined : fromRateTables(tables), [problems, tables]);
  const changed = useMemo(() => rates ? changedTables(base?.configuration.rates, rates) : [], [base, rates]);
  const suggested = 'Rates: ' + changed.join(', ');
  // Derived while rendering, so a publish right after typing already sees it.
  const note = noteEdited ? userNote : (changed.length ? suggested : '');

  // Compared as typed, so a value that is not yet valid counts as an edit too.
  const release = useUnsavedGuard(Boolean(base) && (noteEdited || !same(tables, toRateTables(base!.configuration.rates))));

  if (!base) return <>
    <Notice text={loadError} error />
    {!loadError && <p role="status">Loading revision…</p>}
  </>;
  const label = base.display.account_type.label;

  const edit = (index: number, change: (table: RateTable) => RateTable) => {
    setTables(current => current.map((table, i) => i === index ? change(table) : table));
    setError(''); setDiagnostics([]); setLatest(undefined);
  };
  const editVersion = (t: number, v: number, change: (tiers: TierRow[], date: string) => { tiers?: TierRow[]; date?: string }) =>
    edit(t, table => ({ ...table, versions: table.versions.map((version, i) => {
      if (i !== v) return version;
      const next = change(version.tiers, version.date);
      return { date: next.date ?? version.date, tiers: next.tiers ?? version.tiers };
    }) }));

  const canPublish = !busy && problems.length === 0 && changed.length > 0;
  async function publish(event: FormEvent) {
    event.preventDefault();
    if (!base || !rates || !canPublish) return;
    setError(''); setDiagnostics([]); setLatest(undefined);
    setBusy(true);
    try {
      const published = await api.publishType({ ...base.configuration, rates }, {
        ...(base.presentation && { presentation: base.presentation }),
        base_revision: revision,
        ...(base.calendars?.length && { calendars: base.calendars.map(binding => binding.revision) }),
        ...(note.trim() && { note: note.trim() }),
      });
      release();
      window.location.hash = studioRevisionPath(published.product_revision);
    } catch (failure) {
      const failed = describePublishFailure(failure);
      setError(failed.message);
      setDiagnostics(failed.diagnostics);
      if (failed.conflict) void latestRevisionOf(api, base.lineage).then(setLatest).catch(() => undefined);
    } finally {
      setBusy(false);
    }
  }

  return <form onSubmit={event => void publish(event)}>
    <PageTitle title={'Rates · ' + label + ' revision ' + base.number}
      description="Rates are part of the Account Type. Publishing makes a new revision; accounts stay on the one they opened with.">
      {tables.length > 0 && <Button type="submit" disabled={!canPublish}>Publish revision</Button>}
    </PageTitle>
    {tables.length > 0 && changed.length === 0 && problems.length === 0 && <p role="status">No changes yet.</p>}
    <PublishErrors error={error} latest={latest} diagnostics={diagnostics} />
    {tables.length === 0 && <p className="empty">This Account Type has no rate tables.</p>}
    {tables.map((table, t) => {
      const tableProblems = problems.filter(problem => problem.table === table.name);
      return <section className="panel" key={t}>
        <div className="panel-head"><h2>{displayModelName(table.name)}</h2></div>
        <div className="panel-body">
          {table.versions.map((version, v) => <fieldset className="rate-version" key={v} disabled={busy}>
            <div className="rate-actions">
              <label className="note-field">Effective from
                <input type="text" inputMode="numeric" aria-label={'Effective from, ' + table.name} value={version.date}
                  onChange={event => editVersion(t, v, () => ({ date: event.target.value }))} />
              </label>
              <Button type="button" variant="outline" onClick={() =>
                edit(t, current => ({ ...current, versions: current.versions.filter((_, i) => i !== v) }))}>
                <Trash2 />Remove effective date</Button>
            </div>
            <div className="table-scroll"><table>
              <thead><tr><th>From</th><th>To</th><th>Rate (%)</th><th /></tr></thead>
              <tbody>{version.tiers.map((row, r) => {
                const set = (key: keyof TierRow) => (event: { target: { value: string } }) =>
                  editVersion(t, v, tiers => ({ tiers: tiers.map((item, i) => i === r ? { ...item, [key]: event.target.value } : item) }));
                const where = ', ' + version.date + ', ' + table.name;
                return <tr key={r}>
                  <td><input type="text" className="numeric-input" inputMode="decimal" aria-label={'From tier ' + (r + 1) + where} value={row.from} onChange={set('from')} /></td>
                  <td><input type="text" className="numeric-input" inputMode="decimal" aria-label={'To tier ' + (r + 1) + where} value={row.to} onChange={set('to')} /></td>
                  <td><input type="text" inputMode="decimal" aria-label={'Rate (%) tier ' + (r + 1) + where} value={row.percent} onChange={set('percent')} /></td>
                  <td><Button type="button" variant="outline" aria-label={'Remove tier ' + (r + 1)} onClick={() =>
                    editVersion(t, v, tiers => ({ tiers: tiers.filter((_, i) => i !== r) }))}><Trash2 /></Button></td>
                </tr>;
              })}</tbody>
            </table></div>
            <div><Button type="button" variant="outline" onClick={() => editVersion(t, v, tiers =>
              ({ tiers: [...tiers, { from: tiers.length ? tiers[tiers.length - 1].to : '0', to: '', percent: '' }] }))}>
              <Plus />Add tier</Button></div>
          </fieldset>)}
          <div><Button type="button" variant="outline" onClick={() => edit(t, current => {
            const valid = current.versions.filter(version => isRealDate(version.date));
            const last = valid.reduce<RateVersion | undefined>((best, version) => !best || version.date > best.date ? version : best, undefined);
            return { ...current, versions: [...current.versions, { date: '', tiers: last ? last.tiers.map(row => ({ ...row })) : [] }] };
          })}><Plus />Add effective date</Button></div>
          {tableProblems.length > 0 && <div role="alert" className="notice error"><ul>
            {collapseFieldProblems(tableProblems).map((problem, index) => <li key={index}>
              {[problem.date || 'No date', problem.row !== undefined ? 'tier ' + (problem.row + 1) : undefined].filter(Boolean).join(', ')}: {problem.message}
            </li>)}
          </ul></div>}
        </div>
      </section>;
    })}
    {tables.length > 0 && <section className="panel"><div className="panel-body">
      <label className="note-field">Note
        <input type="text" value={note} maxLength={200} disabled={busy}
          onChange={event => { setUserNote(event.target.value); setNoteEdited(true); }} />
      </label>
    </div></section>}
  </form>;
}
