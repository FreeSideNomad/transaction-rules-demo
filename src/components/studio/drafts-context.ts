import { createDraftStore, type DraftStore } from '../../lib/studio-drafts';

/** The one store for this tab. Every Studio screen reads and writes drafts through it. */
export const draftStore: DraftStore = createDraftStore(localStorage);
