import type { AccountApi, PublishedAccountType } from '../../account-api';
import { latestOf } from '../../lib/revisions';
import { editDraft, type Draft } from '../../lib/studio-drafts';
import { draftStore } from './drafts-context';

/** The lineage's edit draft, made from its latest revision if there is none (one edit draft per lineage).
 *  The draft is made from the latest revision: an older one could only be published over a newer one.
 *  `stillOpen` is checked after the lookups; when it says no, nothing is saved. */
export async function openEditDraft(api: AccountApi, revision: string, stillOpen: () => boolean = () => true): Promise<Draft | undefined> {
  const opened: PublishedAccountType = await api.getType(revision);
  const latest = latestOf(await api.listTypes(opened.lineage));
  if (!stillOpen()) return undefined;
  const existing = draftStore.editDraftFor(opened.lineage);
  // The check and the save follow the awaits with no gap, so a second run finds the first one's draft.
  return existing ?? draftStore.save({ ...editDraft(latest.number > opened.number ? latest : opened), updated_at: '' });
}
