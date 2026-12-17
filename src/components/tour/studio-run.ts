import { useEffect, useState } from 'react';
import type { AccountApi, CalendarRevision, Tour, TourStep } from '../../account-api';
import { asConfiguration } from '../../lib/configuration-doc';
import type { Presentation } from '../../lib/presentation-doc';
import { assembleDraft } from '../../lib/studio-assemble';
import { blankDraft, lineageOf, type Draft } from '../../lib/studio-drafts';
import { checklist, nextRunNumber, type ChecklistItem, type Piece } from '../../lib/studio-pieces';
import { draftStore } from '../studio/drafts-context';
import { draftSession } from '../studio/draft-session';
import { toRateTables, typedRateDiagnostics } from '../../lib/rate-tables';

type Start = NonNullable<Tour['start']>;

/** The new draft a studio run starts from, named and labelled for the next run number. */
export function runDraft(start: Start, lineages: readonly string[], newId?: () => string): Omit<Draft, 'updated_at'> {
  const n = nextRunNumber(start.name_prefix, lineages);
  const blank = newId ? blankDraft(newId) : blankDraft();
  return {
    ...blank,
    configuration: asConfiguration({ name: `${start.name_prefix}_${n}` }),
    presentation: { presentation_version: 1, account_type: { label: `${start.label} (tour ${n})` } } as Presentation,
  };
}

/** Saves a run's draft and returns its id and lineage. */
export async function startStudioRun(api: AccountApi, tour: Tour): Promise<{ draftId: string; lineage: string }> {
  if (!tour.start) throw new Error('This tour has no start.');
  const lineages = [...(await api.listTypes()).map(type => type.lineage), ...draftStore.list().map(lineageOf)];
  const saved = draftStore.save({ ...runDraft(tour.start, lineages), updated_at: new Date().toISOString() });
  return { draftId: saved.id, lineage: lineageOf(saved) };
}

export type StudioStepState = { items?: ChecklistItem[]; valid?: boolean; draftMissing: boolean };

/** Polls the run's draft while a build step or checkpoint is showing: the checklist, and whether the draft describes. */
export function useStudioStep(api: AccountApi, step: TourStep | undefined, draftId: string | undefined, published: boolean): StudioStepState {
  // The state is tagged with the step it was computed for: on the render where the step changes, the
  // previous step's items are still held here until the effect below resets them, and must not be read.
  const key = `${draftId}:${step?.id}`;
  const [keyed, setKeyed] = useState<{ key: string; state: StudioStepState }>({ key, state: { draftMissing: false } });
  const state = keyed.key === key ? keyed.state : { draftMissing: false };
  const setState = (update: StudioStepState | ((previous: StudioStepState) => StudioStepState)) =>
    setKeyed(previous => {
      const state = typeof update === 'function' ? update(previous.key === key ? previous.state : { draftMissing: false }) : update;
      return previous.key === key && previous.state === state ? previous : { key, state };
    });
  const build = step?.build as Piece[] | undefined;
  const checkpoint = step?.expect?.valid === true;
  useEffect(() => {
    setState({ draftMissing: false });
    if (!draftId || published) return;
    let active = true, timer = 0, validatedAt = '', described = false;
    const calendars: Record<string, CalendarRevision> = {};
    const tick = async () => {
      const draft = draftStore.get(draftId);
      if (!draft) { if (active) setState({ draftMissing: true }); return; }
      const items = checklist(build ?? [], draft);
      if (active) setState(previous => JSON.stringify(previous.items) === JSON.stringify(items) && !previous.draftMissing
        ? previous : { ...previous, items, draftMissing: false });
      if (!checkpoint) return;
      // Entries Studio holds but has not applied keep the draft from publishing, so it is not valid yet: rate rows typed
      // but not sound and JSON not applied (both kept in the draft), and anything a workspace on it reports.
      const unfinished = draftSession.hasUnfinished(draftId) || !!draft.json_pending
        || typedRateDiagnostics(toRateTables(draft.configuration.rates), draft.typed_rates ?? {}).length > 0;
      if (draft.updated_at === validatedAt) {
        const valid = described && !unfinished;
        if (active) setState(previous => previous.valid === undefined || previous.valid === valid ? previous : { ...previous, valid });
        return;
      }
      validatedAt = draft.updated_at;
      if (active) setState(previous => ({ ...previous, valid: undefined }));
      let valid = false;
      try {
        for (const binding of draft.bindings) calendars[binding.revision] ??= await api.getCalendar(binding.revision);
        const assembled = assembleDraft(draft, calendars);
        if (assembled) {
          await api.describeType(assembled as Record<string, unknown>, draft.presentation as Record<string, unknown> | undefined);
          valid = true;
        }
      } catch { valid = false; }
      if (active && validatedAt === draft.updated_at) {
        described = valid;
        setState(previous => ({ ...previous, valid: valid && !unfinished }));
      }
    };
    const loop = () => { void tick().finally(() => { if (active) timer = window.setTimeout(loop, 300); }); };
    loop();
    return () => { active = false; clearTimeout(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, draftId, build, checkpoint, published, key]);
  return state;
}

/** A studio run's step with its control turned into the id the action was published with; other steps are unchanged. */
export function liveStep(step: TourStep, studio: boolean, controls: Record<string, string> | undefined): TourStep {
  return studio && step.control ? { ...step, control: controls?.[step.control] ?? step.control } : step;
}
