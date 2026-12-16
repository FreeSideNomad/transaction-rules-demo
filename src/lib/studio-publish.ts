import { AccountHttpError, LineageConflict, type AccountApi, type CalendarRevision, type Diagnostic } from '../account-api';
import { prune } from './presentation-doc';
import type { Draft } from './studio-drafts';
import { lineageOf } from './studio-drafts';
import { latestOf } from './revisions';

export type PublishOutcome =
  /** `draft` is the draft as it stood once its calendar edits were published. */
  | { kind: 'published'; revision: string; draft: Draft }
  | { kind: 'calendar_conflict'; name: string; draft: Draft }
  | { kind: 'type_conflict'; latest?: string; draft: Draft }
  | { kind: 'failed'; message: string; diagnostics: Diagnostic[]; code?: string; draft: Draft };

// The real client reports a 409 revision_conflict as LineageConflict; a bare 409 may still arrive as an HTTP error.
const conflict = (failure: unknown) => failure instanceof LineageConflict || (failure instanceof AccountHttpError && failure.status === 409);

export async function publishDraft(api: AccountApi, draft: Draft, _revisions: Record<string, CalendarRevision>, note: string): Promise<PublishOutcome> {
  let current = draft;
  for (const binding of draft.bindings) {
    const edit = current.calendar_edits[binding.name];
    if (!edit) continue;
    try {
      // A calendar created in this draft has no base revision yet.
      const published = await api.publishCalendar(edit.calendar, edit.base_revision || undefined);
      const { [binding.name]: _done, ...rest } = current.calendar_edits;
      current = { ...current, calendar_edits: rest,
        bindings: current.bindings.map(b => b.name === binding.name ? { name: b.name, revision: published.revision } : b) };
    } catch (failure) {
      if (conflict(failure)) return { kind: 'calendar_conflict', name: binding.name, draft: current };
      return failed(failure, current, current !== draft);
    }
  }
  try {
    const published = await api.publishType(current.configuration as Record<string, unknown>, {
      ...(current.presentation && { presentation: prune(current.presentation) as Record<string, unknown> }),
      ...(current.origin === 'edit' && current.base_revision && { base_revision: current.base_revision }),
      ...(current.bindings.length && { calendars: current.bindings.map(b => b.revision) }),
      ...(note.trim() && { note: note.trim() }),
    });
    return { kind: 'published', revision: published.product_revision, draft: current };
  } catch (failure) {
    if (conflict(failure)) {
      const lineage = await api.listTypes(lineageOf(current)).catch(() => []);
      return { kind: 'type_conflict', latest: lineage.length ? latestOf(lineage).product_revision : undefined, draft: current };
    }
    return failed(failure, current, current !== draft);
  }
}

function failed(failure: unknown, draft: Draft, calendarsPublished: boolean): PublishOutcome {
  const base = failure instanceof AccountHttpError ? failure.message : String(failure);
  return { kind: 'failed', draft, diagnostics: failure instanceof AccountHttpError ? failure.diagnostics : [],
    ...(failure instanceof AccountHttpError && { code: failure.code }),
    message: calendarsPublished ? base + ' The new calendar revisions exist and are not yet used; publishing again reuses them.' : base };
}

/** What to do with the stored draft once a publish of `snapshot` has finished. */
export type Reconciled =
  | { action: 'none' }
  | { action: 'remove' }
  | { action: 'keep'; draft: Draft; /** The stored draft was edited after the publish started. */ edited: boolean };

const sameEdit = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** The calendar edits the publish made are recorded on the stored draft, unless it was edited again since. */
function withPublishedCalendars(stored: Draft, snapshot: Draft, after: Draft): Draft {
  let next = stored;
  for (const name of Object.keys(snapshot.calendar_edits)) {
    if (name in after.calendar_edits || !sameEdit(stored.calendar_edits[name], snapshot.calendar_edits[name])) continue;
    const bound = after.bindings.find(b => b.name === name);
    const { [name]: _done, ...rest } = next.calendar_edits;
    next = { ...next, calendar_edits: rest, bindings: bound ? next.bindings.map(b => b.name === name ? bound : b) : next.bindings };
  }
  return next;
}

/**
 * A publish takes time and the draft may change under it. `snapshot` is the stored draft as it was when the publish
 * started: when the stored one still has its `updated_at` nothing changed and the outcome applies whole; otherwise the
 * newer draft is kept, with only what the publish did recorded on it. A draft discarded meanwhile is never recreated.
 */
export function reconcilePublish(stored: Draft | undefined, snapshot: Draft, outcome: PublishOutcome): Reconciled {
  if (!stored) return { action: 'none' };
  const unchanged = stored.updated_at === snapshot.updated_at;
  if (unchanged) return outcome.kind === 'published' ? { action: 'remove' } : { action: 'keep', draft: outcome.draft, edited: false };
  return { action: 'keep', edited: true, draft: keepEdited(stored, snapshot, outcome) };
}

/** `current` is a draft edited since `snapshot` was published: it keeps its edits and records what the publish did. */
export function keepEdited(current: Draft, snapshot: Draft, outcome: PublishOutcome): Draft {
  const merged = withPublishedCalendars(current, snapshot, outcome.draft);
  // The published version is now the draft's base: its lineage exists, so the draft goes on as an edit of it.
  return outcome.kind === 'published' ? { ...merged, origin: 'edit', base_revision: outcome.revision } : merged;
}
