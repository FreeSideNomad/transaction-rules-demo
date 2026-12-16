import { AccountHttpError, LineageConflict, type AccountApi, type CalendarRevision, type Diagnostic } from '../account-api';
import { prune } from './presentation-doc';
import type { Draft } from './studio-drafts';
import { lineageOf } from './studio-drafts';
import { latestOf } from './revisions';

export type PublishOutcome =
  | { kind: 'published'; revision: string }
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
    return { kind: 'published', revision: published.product_revision };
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
