import { useEffect, useRef, useState } from 'react';
import { Plus } from 'lucide-react';
import type { AccountApi, AccountSummaryResource, PublishedAccountType } from '../../account-api';
import { modeLabels } from '../../lib/presentation';
import { latestByLineage } from '../../lib/revisions';
import { toRateTables, typedRateDiagnostics } from '../../lib/rate-tables';
import { duplicateNameProblem, lineageOf, type Draft } from '../../lib/studio-drafts';
import { Badge, Notice, PageTitle } from '../page-chrome';
import { TourList } from '../tour/tour-list';
import { Button } from '../ui/button';
import { DuplicateDialog, createDuplicate } from './duplicate-dialog';
import { draftStore } from './drafts-context';
import { studioPaths } from './studio-routes';
import { settled, useDriver } from './tour-drivers';
import { onTestReset } from '../../lib/test-reset';

// The unreadable-drafts notice is shown once per page load, not on every return to the catalog.
let droppedShown = false;
onTestReset(() => { droppedShown = false; });

function ago(iso: string, now = Date.now()) {
  const seconds = Math.max(0, Math.round((now - Date.parse(iso)) / 1000));
  if (!Number.isFinite(seconds)) return '';
  if (seconds < 60) return 'just now';
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return minutes + (minutes === 1 ? ' minute ago' : ' minutes ago');
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return hours + (hours === 1 ? ' hour ago' : ' hours ago');
  const days = Math.floor(hours / 24);
  return days + (days === 1 ? ' day ago' : ' days ago');
}

const labelOfDraft = (draft: Draft) => draft.presentation?.account_type?.label || lineageOf(draft) || 'Untitled Account Type';

function DraftCard({ draft, revisions }: { draft: Draft; revisions: PublishedAccountType[] }) {
  const base = revisions.find(revision => revision.product_revision === draft.base_revision);
  const baseLabel = base && (base.display.account_type.label || base.lineage);
  const origin = draft.origin === 'edit' ? (base ? `Draft of revision ${base.number}` : 'Draft of a revision')
    : draft.origin === 'duplicate' ? (base ? `Copy of ${baseLabel} revision ${base.number}` : 'Copy of an Account Type')
      : 'New Account Type';
  // Rows typed but not sound yet were never seen by the engine, so they count here too.
  const unfinished = typedRateDiagnostics(toRateTables(draft.configuration.rates), draft.typed_rates ?? {}).length;
  const validation = unfinished
    ? { state: 'invalid' as const, count: (draft.last_validation?.state === 'invalid' ? draft.last_validation.count : 0) + unfinished }
    : draft.last_validation;
  return <li className="catalog-draft">
    <a className="row-link" href={studioPaths.draft(draft.id)}>{labelOfDraft(draft)}</a>
    <small className="lineage-name">{origin}</small>
    <small className="lineage-name mono">{lineageOf(draft) || 'no name yet'}</small>
    <span className="catalog-draft-meta">
      <small>{ago(draft.updated_at)}</small>
      {validation ? <Badge tone={validation.state === 'valid' ? 'live' : 'adjustment'}>
        {validation.state === 'valid' ? 'Valid' : validation.count === 1 ? '1 problem' : validation.count + ' problems'}</Badge>
        : <Badge>Not validated</Badge>}
    </span>
  </li>;
}

export function Catalog({ api }: { api: AccountApi }) {
  const [revisions, setRevisions] = useState<PublishedAccountType[]>();
  const [accounts, setAccounts] = useState<AccountSummaryResource[]>([]);
  const [error, setError] = useState('');
  const [duplicating, setDuplicating] = useState<PublishedAccountType>();
  const [dropped] = useState(() => droppedShown ? 0 : draftStore.dropped);
  useEffect(() => { droppedShown = true; }, []);
  useEffect(() => {
    let active = true;
    void Promise.all([api.listTypes(), api.listAccounts()]).then(([types, opened]) => {
      if (!active) return;
      setRevisions(types);
      setAccounts(opened);
    }).catch(failure => { if (active) setError(String(failure)); });
    return () => { active = false; };
  }, [api]);
  const drafts = draftStore.list();
  const loaded = useRef(revisions);
  loaded.current = revisions;
  // The same path as the Duplicate dialog: the name is checked against the lineages and drafts, the draft is saved, the workspace opens.
  useDriver('duplicate', async (lineage, name, label) => {
    await settled(() => loaded.current !== undefined);
    const all = loaded.current ?? [];
    const latest = latestByLineage(all).find(item => item.lineage === lineage);
    if (!latest) throw new Error(`Duplicate: there is no Account Type called ${lineage}.`);
    const problem = duplicateNameProblem(name, [...all.map(item => item.lineage), ...draftStore.list().filter(d => d.origin !== 'edit').map(lineageOf).filter(Boolean)]);
    if (problem) throw new Error('Duplicate: ' + problem);
    const id = createDuplicate(latest, name, label);
    window.location.hash = studioPaths.draft(id);
    try { await settled(() => window.location.hash.startsWith(studioPaths.draft(id)) && !!document.querySelector('[data-tour="studio:draft-state"]')); }
    catch { throw new Error('duplicate: the copy was saved but its workspace did not open.'); }
    return id;
  });
  const rows = latestByLineage(revisions ?? []).map(latest => {
    const ids = new Set((revisions ?? []).filter(item => item.lineage === latest.lineage).map(item => item.product_revision));
    return { latest, accounts: accounts.filter(account => ids.has(account.snapshot.productRevision)).length };
  });
  return <>
    <PageTitle title="Account types"
      description="Each Account Type is a lineage of immutable revisions. Accounts stay on the revision they opened with.">
      <Button asChild><a href={studioPaths.catalog + '/new'} data-tour="studio:new"><Plus />New Account Type</a></Button>
    </PageTitle>
    <Notice text={error} error />
    <Notice text={dropped ? `${dropped} unreadable ${dropped === 1 ? 'draft was' : 'drafts were'} removed.` : ''} />
    <TourList api={api} kind="studio" title="Build a product, step by step" />
    {drafts.length > 0 && <section className="panel" aria-labelledby="catalog-drafts">
      <div className="catalog-heading"><h2 id="catalog-drafts">Drafts in this browser</h2></div>
      <ul className="catalog-drafts">{drafts.map(draft => <DraftCard key={draft.id} draft={draft} revisions={revisions ?? []} />)}</ul>
    </section>}
    <section className="panel" aria-labelledby="catalog-published">
      <div className="catalog-heading"><h2 id="catalog-published">Published</h2></div>
      {!revisions ? (error ? null : <p className="empty" role="status">Loading Account Types…</p>)
        : rows.length ? <div className="table-scroll"><table>
          <thead><tr><th>Account Type</th><th>Latest</th><th className="numeric">Accounts</th><th>Modes</th><th>Actions</th></tr></thead>
          <tbody>{rows.map(({ latest, accounts: count }) => {
            const lineage = latest.lineage;
            const editing = draftStore.editDraftFor(lineage);
            return <tr key={lineage} data-tour={`studio:row:${lineage}`}>
              <td><a className="row-link" href={studioPaths.revision(latest.product_revision)}>{latest.display.account_type.label}</a>
                <small className="lineage-name mono">{lineage}</small></td>
              <td>revision {latest.number}</td>
              <td className="numeric">{count}</td>
              <td><span className="catalog-modes">{latest.display.opening.modes.map(mode =>
                <Badge key={mode} tone={mode}>{modeLabels[mode]}</Badge>)}</span></td>
              <td><span className="actions">
                {editing
                  ? <Button asChild variant="outline" size="sm"><a data-tour={`studio:edit:${lineage}`} href={studioPaths.draft(editing.id)}>Continue draft</a></Button>
                  : <Button asChild variant="outline" size="sm"><a data-tour={`studio:edit:${lineage}`} href={studioPaths.catalog + '/' + encodeURIComponent(latest.product_revision) + '/edit'}>Edit</a></Button>}
                <Button type="button" variant="outline" size="sm" data-tour={`studio:duplicate:${lineage}`}
                  onClick={() => setDuplicating(latest)}>Duplicate</Button>
              </span></td>
            </tr>;
          })}</tbody>
        </table></div> : <p className="empty">No Account Types are published yet.</p>}
    </section>
    {duplicating && <DuplicateDialog revision={duplicating} lineages={[...rows.map(row => row.latest.lineage), ...drafts.filter(d => d.origin !== 'edit').map(lineageOf).filter(Boolean)]}
      onClose={() => setDuplicating(undefined)} onDone={id => { window.location.hash = studioPaths.draft(id); }} />}
  </>;
}
