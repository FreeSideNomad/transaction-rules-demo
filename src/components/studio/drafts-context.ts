import { createDraftStore, type DraftStore } from '../../lib/studio-drafts';
import { onTestReset } from '../../lib/test-reset';

let store: DraftStore | undefined;
// Made on first use, so importing Studio code never touches localStorage.
const lazy = () => store ??= createDraftStore(localStorage);
onTestReset(() => { store = undefined; });

/** The one store for this tab. Every Studio screen reads and writes drafts through it. */
export const draftStore: DraftStore = {
  get dropped() { return lazy().dropped; },
  list: () => lazy().list(), get: id => lazy().get(id), save: draft => lazy().save(draft), remove: id => lazy().remove(id),
  recordValidation: (id, value) => lazy().recordValidation(id, value),
  editDraftFor: lineage => lazy().editDraftFor(lineage),
};
