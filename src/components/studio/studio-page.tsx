import { useEffect, useRef, useState } from 'react';
import type { AccountApi } from '../../account-api';
import { AccountHttpError } from '../../account-api';
import { blankDraft } from '../../lib/studio-drafts';
import { bindRevision } from '../../lib/studio-calendar-edits';
import { Notice } from '../page-chrome';
import { draftStore } from './drafts-context';
import { draftSession } from './draft-session';
import { openEditDraft } from './edit-draft';
import { studioPaths, type StudioRoute } from './studio-routes';
import type { SectionId } from '../../lib/studio-diagnostics';
import { Workspace } from './workspace';
import { Catalog } from './catalog';
import { Compare, DraftCompare } from './compare';
import { CalendarCatalog, CalendarPage } from './calendars';

// The draft's route takes the old route's place in the history.
const open = (id: string, section: SectionId) => {
  window.location.replace(studioPaths.draft(id, section));
};

/** Old `…/edit` and `…/rates` routes: open the lineage's edit draft, making it from the latest revision if there is none. */
/** `?bind=<calendar revision>`: the draft binds that revision, after asking when it would drop the draft's holiday edits for that calendar.
 *  Works on the draft as it is stored after the lookup, never on an earlier copy. Declining the question is not a failure. */
const PUBLISHING = 'This draft is being published, so the calendar could not be bound. Try again when it has finished.';
async function bindCalendar(api: AccountApi, draftId: string, calendarRevision: string, stillOpen: () => boolean): Promise<void> {
  const found = await api.getCalendar(calendarRevision);
  const draft = draftStore.get(draftId);
  if (!stillOpen() || !draft) return;
  // A draft being published cannot change: what is written now would be lost when the publish ends.
  if (draftSession.isPublishing(draft.id)) throw new Error(PUBLISHING);
  const bound = bindRevision(draft, found, hasEdits => !hasEdits
    || confirm(`Bind ${found.lineage} revision ${found.number}? The changes in this draft for ${found.lineage} will be discarded.`));
  if (bound !== draft) draftStore.save(bound);
}

function LegacyEdit({ api, revision, section, bind }: { api: AccountApi; revision: string; section: SectionId; bind?: string }) {
  const [failure, setFailure] = useState('');
  const [unbound, setUnbound] = useState<{ id: string; why: string }>();
  useEffect(() => {
    let active = true;
    const started = window.location.hash;
    // The route this opens from: a link followed meanwhile changes the address before this is gone.
    const here = () => active && window.location.hash === started;
    (async () => {
      const draft = await openEditDraft(api, revision, here);
      if (!draft) return;
      if (bind) {
        try { await bindCalendar(api, draft.id, bind, here); }
        catch (failure) {
          // The draft is fine; only the calendar choice was lost, so say so and let the person carry on.
          if (here()) setUnbound({ id: draft.id, why: failure instanceof Error && failure.message === PUBLISHING ? PUBLISHING : 'The calendar revision could not be bound to this draft.' });
          return;
        }
      }
      if (here()) open(draft.id, section);
    })().catch(error => {
      if (here()) setFailure(error instanceof AccountHttpError && error.status === 404 ? 'This revision is not in this workspace.' : 'The revision could not be opened.');
    });
    return () => { active = false; };
  }, [api, revision, section, bind]);
  if (unbound) return <><Notice text={unbound.why} error />
    <a href={studioPaths.draft(unbound.id, section)}>Open the draft anyway</a></>;
  return failure ? <><Notice text={failure} error /><a href={studioPaths.catalog}>Back to Account types</a></> : <p role="status">Opening the draft…</p>;
}

function LegacyNew() {
  const started = useRef(false);
  useEffect(() => {
    // A second run of this effect, under StrictMode, must not make a second draft.
    if (started.current) return;
    started.current = true;
    open(draftStore.save({ ...blankDraft(), updated_at: '' }).id, 'overview');
  }, []);
  return <p role="status">Opening the draft…</p>;
}

export function StudioPage({ route, api, bind }: { route: StudioRoute; api: AccountApi; bind?: string }) {
  switch (route.page) {
    case 'draft':
      return draftStore.get(route.draft)
        ? <Workspace api={api} mode={{ kind: 'draft', id: route.draft }} section={route.section} />
        : <section className="studio-missing"><h1>This draft is not in this browser</h1>
          <p>Drafts are kept in the browser that made them.</p><a href={studioPaths.catalog}>Back to Account types</a></section>;
    case 'legacy-edit': return <LegacyEdit api={api} revision={route.revision} section={route.section} bind={bind} key={route.revision + route.section + (bind ?? '')} />;
    case 'revision': return <Workspace api={api} mode={{ kind: 'revision', revision: route.revision, published: route.published }} section={route.section} />;
    case 'draft-compare': return <DraftCompare api={api} draft={route.draft} against={route.against} />;
    case 'compare': return <Compare api={api} left={{ revision: route.left }} right={{ revision: route.right }} key={route.left + route.right} />;
    case 'legacy-new': return <LegacyNew />;
    case 'catalog': return <Catalog api={api} />;
    case 'calendars': return <CalendarCatalog api={api} />;
    case 'calendar': return <CalendarPage api={api} id={route.revision} key={route.revision} />;
    default: return <Notice text="This page arrives in a later step." />;
  }
}
