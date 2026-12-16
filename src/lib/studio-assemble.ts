import type { CalendarRevision, PublishedAccountType } from '../account-api';
import { asConfiguration, type Configuration } from './configuration-doc';
import { withBoundCalendars, withoutCalendars } from './configuration-calendars';
import { configurationNote } from './configuration-note';
import { joinNotes, presentationNote } from './presentation-note';
import { prune } from './presentation-doc';
import type { Draft } from './studio-drafts';

export function draftCalendars(draft: Draft, revisions: Record<string, CalendarRevision>): Record<string, unknown>[] | undefined {
  const bodies = draft.bindings.map(binding => draft.calendar_edits[binding.name]?.calendar ?? revisions[binding.revision]?.calendar);
  return bodies.every(Boolean) ? bodies as Record<string, unknown>[] : undefined;
}

export function assembleDraft(draft: Draft, revisions: Record<string, CalendarRevision>): Configuration | undefined {
  if (!draft.bindings.length) return draft.configuration;
  const bodies = draftCalendars(draft, revisions);
  return bodies && asConfiguration(withBoundCalendars(draft.configuration, bodies));
}

export function suggestedNote(draft: Draft, base: PublishedAccountType | undefined): string {
  const edited = Object.keys(draft.calendar_edits);
  const calendars = edited.length ? 'Calendars: ' + edited.join(', ') : '';
  const before = base && asConfiguration(withoutCalendars(base.configuration as Configuration, true) as Record<string, unknown>);
  return joinNotes([calendars, configurationNote(before, draft.configuration),
    presentationNote(base?.presentation ?? undefined, draft.presentation && prune(draft.presentation))]);
}
