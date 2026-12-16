import { useEffect, useRef, useState } from 'react';
import type { AccountApi } from '../../account-api';
import { AccountHttpError } from '../../account-api';
import { latestOf } from '../../lib/revisions';
import { blankDraft, editDraft, type Draft } from '../../lib/studio-drafts';
import { switchRevision } from '../../lib/studio-calendar-edits';
import { Notice } from '../page-chrome';
import { draftStore } from './drafts-context';
import { leaveGuard } from '../use-unsaved-guard';
import { studioPaths, type StudioRoute } from './studio-routes';
import type { SectionId } from '../../lib/studio-diagnostics';
import { Workspace } from './workspace';
import { Catalog } from './catalog';

// The draft's route takes the old route's place in the history, and the guard keeps its position.
const open = (id: string, section: SectionId) => {
  leaveGuard.replacing();
  window.location.replace(studioPaths.draft(id, section));
};

/** Old `…/edit` and `…/rates` routes: open the lineage's edit draft, making it from the latest revision if there is none. */
/** `?bind=<calendar revision>`: the draft binds that revision, after asking when it would drop the draft's holiday edits for that calendar.
 *  Works on the draft as it is stored after the lookup, never on an earlier copy. Declining the question is not a failure. */
async function bindCalendar(api: AccountApi, draftId: string, calendarRevision: string, stillOpen: () => boolean): Promise<void> {
  const found = await api.getCalendar(calendarRevision);
  const draft = draftStore.get(draftId);
  if (!stillOpen() || !draft) return;
  const binding = draft.bindings.find(b => b.name === found.lineage);
  if (!binding || binding.revision === found.revision) return;
  if (draft.calendar_edits[found.lineage]
    && !confirm(`Bind ${found.lineage} revision ${found.number}? The holiday changes in this draft for ${found.lineage} will be discarded.`)) return;
  draftStore.save(switchRevision(draft, found.lineage, found.revision));
}

function LegacyEdit({ api, revision, section, bind }: { api: AccountApi; revision: string; section: SectionId; bind?: string }) {
  const [failure, setFailure] = useState('');
  const [unbound, setUnbound] = useState<string>();
  useEffect(() => {
    let active = true;
    (async () => {
      const opened = await api.getType(revision);
      // The draft is made from the latest revision: an older one could only be published over a newer one.
      const latest = latestOf(await api.listTypes(opened.lineage));
      if (!active) return;
      const existing = draftStore.editDraftFor(opened.lineage);
      // The check and the save follow the awaits with no gap, so a second run of this effect finds the first one's draft.
      const draft = existing ?? draftStore.save({ ...editDraft(latest.number > opened.number ? latest : opened), updated_at: '' });
      if (bind) {
        try { await bindCalendar(api, draft.id, bind, () => active); }
        catch {
          // The draft is fine; only the calendar choice was lost, so say so and let the person carry on.
          if (active) setUnbound(draft.id);
          return;
        }
      }
      if (active) open(draft.id, section);
    })().catch(error => {
      if (active) setFailure(error instanceof AccountHttpError && error.status === 404 ? 'This revision is not in this workspace.' : 'The revision could not be opened.');
    });
    return () => { active = false; };
  }, [api, revision, section, bind]);
  if (unbound) return <><Notice text="The calendar revision could not be bound to this draft." error />
    <a href={studioPaths.draft(unbound, section)}>Open the draft anyway</a></>;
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
    case 'legacy-new': return <LegacyNew />;
    case 'catalog': return <Catalog api={api} />;
    default: return <Notice text="This page arrives in a later step." />;
  }
}
