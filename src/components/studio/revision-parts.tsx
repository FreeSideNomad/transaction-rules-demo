import { useEffect, useRef, useState } from 'react';
import type { AccountApi, PublishedAccountType } from '../../account-api';
import { lineageOf } from '../../lib/studio-drafts';
import { configuredOpeningPath } from '../configured-accounts';
import { Notice } from '../page-chrome';
import { Button } from '../ui/button';
import { draftStore } from './drafts-context';
import { DuplicateDialog } from './duplicate-dialog';
import { openEditDraft } from './edit-draft';
import { studioPaths } from './studio-routes';

/** Open account is the way on from a revision, so a caller that has just published can make it the primary button. */
export function OpenAccountButton({ revision, emphasised }: { revision: string; emphasised?: boolean }) {
  return <Button asChild variant={emphasised ? 'default' : 'outline'}>
    <a data-tour="studio:open-account" href={configuredOpeningPath(revision)}>Open account</a></Button>;
}

/** The header actions of a revision: Edit as draft, Duplicate, Compare… and Open account. */
export function RevisionActions({ api, found, history, emphasiseOpen }:
  { api: AccountApi; found: PublishedAccountType; history: PublishedAccountType[]; emphasiseOpen?: boolean }) {
  const [duplicating, setDuplicating] = useState<string[]>();
  const [failure, setFailure] = useState('');
  const others = history.filter(item => item.product_revision !== found.product_revision);
  // Leaving before the lookup returns cancels the move: no draft is made and the page is not taken over.
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const editAsDraft = () => {
    setFailure('');
    // Still here means this component is showing and the address is the one the click was made on: the page follows hashchange,
    // so a link followed meanwhile has changed the address before this component is gone.
    const started = window.location.hash;
    const here = () => mounted.current && window.location.hash === started;
    openEditDraft(api, found.product_revision, here).then(
      draft => { if (draft && here()) window.location.hash = studioPaths.draft(draft.id); },
      () => { if (here()) setFailure('The draft could not be opened.'); });
  };
  const duplicate = () => {
    setFailure('');
    api.listTypes().then(
      all => setDuplicating([...all.map(item => item.lineage), ...draftStore.list().filter(d => d.origin !== 'edit').map(lineageOf).filter(Boolean)]),
      () => setFailure('The Account Types could not be listed.'));
  };
  const compare = (other: PublishedAccountType) => {
    // The older revision is the left side, as the comparison reads from old to new.
    const [older, newer] = other.number < found.number ? [other, found] : [found, other];
    window.location.hash = studioPaths.compare(older.product_revision, newer.product_revision);
  };
  return <>
    <div className="actions studio-revision-actions">
      <Button type="button" variant="outline" data-tour="studio:edit-draft" onClick={editAsDraft}>Edit as draft</Button>
      <Button type="button" variant="outline" data-tour="studio:duplicate" onClick={duplicate}>Duplicate</Button>
      {others.length > 0 && <label className="studio-compare">
        <span className="studio-field-label">Compare with</span>
        <select data-tour="studio:compare" value="" onChange={event => { const other = others.find(item => item.product_revision === event.target.value); if (other) compare(other); }}>
          <option value="">Compare…</option>
          {others.map(item => <option key={item.product_revision} value={item.product_revision}>{'revision ' + item.number}</option>)}
        </select>
      </label>}
      <OpenAccountButton revision={found.product_revision} emphasised={emphasiseOpen} />
    </div>
    {failure && <Notice text={failure} error />}
    {duplicating && <DuplicateDialog revision={found} lineages={duplicating}
      onClose={() => setDuplicating(undefined)} onDone={id => { window.location.hash = studioPaths.draft(id); }} />}
  </>;
}

/** The lineage's revisions with their notes and where each was edited from, each a link. */
export function RevisionHistory({ found, history }: { found: PublishedAccountType; history: PublishedAccountType[] }) {
  const number = (id: string | null) => history.find(item => item.product_revision === id)?.number;
  return <aside className="studio-history" aria-label="History">
    <h2>History</h2>
    <ol>{[...history].sort((a, b) => b.number - a.number).map(item => <li key={item.product_revision}>
      <a href={studioPaths.revision(item.product_revision)} aria-current={item.product_revision === found.product_revision ? 'page' : undefined}>{'revision ' + item.number}</a>
      {item.note && <span>{item.note}</span>}
      {item.base_revision && <small>{'edited from revision ' + (number(item.base_revision) ?? '?')}</small>}
    </li>)}</ol>
  </aside>;
}

/** Shown when the revision is not the lineage's latest. */
export function NotLatest({ latest }: { latest: PublishedAccountType }) {
  return <p className="notice studio-banner">
    <span>Revision {latest.number} is the latest. Edit it instead to keep the lineage linear.</span>{' '}
    <a href={studioPaths.revision(latest.product_revision)}>{'Open revision ' + latest.number}</a>
  </p>;
}
