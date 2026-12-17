import type { AccountResource, TourStep } from '../account-api';
import { configuredAccountPath, openingPath } from '../components/account-paths';
import { studioPaths } from '../components/studio/studio-routes';
import type { SectionId } from './studio-diagnostics';

export const TOUR_KEY = 'tour';
export type TourProgress = {
  tourId: string; step: number;
  /** The account the tour follows: an account tour's from the start, a studio tour's from its open step. */
  accountId?: string;
  /** A studio run's draft, its lineage, and its published revision once published. */
  draftId?: string; lineage?: string; revision?: string;
  /** A studio run's action keys mapped to the published action ids, set at the open step. */
  controls?: Record<string, string>;
};

export const screenPath = (accountId: string, step: TourStep) =>
  configuredAccountPath(accountId) + (step.screen === 'history' ? '' : '/' + step.screen)
  + (step.with ? '?with=' + encodeURIComponent(step.with) : '');

export const isPreviewOnly = (step: TourStep) => step.action?.kind === 'forecast';

/** A step finishes when its action is applied to the account. A preview-only step never does: it runs on a copy, so a write is someone else's.
 *  Nor does a step that expects a refusal: an applied action is the very thing it shows cannot happen. */
const STUDIO_ACTIONS = new Set(['publish', 'open']);
export const expectsRefusal = (step: TourStep) => step.expect?.refused !== undefined;
export const completesOnApply = (step: TourStep) =>
  step.action !== undefined && !isPreviewOnly(step) && !expectsRefusal(step) && !STUDIO_ACTIONS.has((step.action as { kind: string }).kind);

/** What an action applied to the tour account does to the step: moves it on, flags the account as differing, or leaves it.
 *  A step that expects a refusal stays when the action goes through: the account is no longer the tour's.
 *  A preview-only step ignores other writes: the step stays, and Next still plays the forecast. So does a studio step. */
export function appliedOutcome(step: TourStep, before: AccountResource, after: AccountResource): 'advance' | 'mismatch' | 'ignore' {
  if (expectsRefusal(step)) return 'mismatch';
  if (!completesOnApply(step)) return 'ignore';
  return meetsExpectation(step, before, after) ? 'advance' : 'mismatch';
}

/** A build step's checklist read against the draft: complete when every piece is held (and a checkpoint's draft is valid),
 *  waiting while a piece is missing or a checkpoint's draft is known to be invalid. Neither while the checklist or the check is pending. */
export function buildState(items: readonly { held: boolean }[] | undefined, checkpoint: boolean, valid: boolean | undefined) {
  const ready = !!items && items.length > 0;
  const held = ready && items.every(item => item.held);
  return { complete: held && (!checkpoint || valid === true), waiting: ready && (!held || (checkpoint && valid === false)) };
}

/** Whether a build step moves on by itself: only once it is complete after it was seen waiting, never on arrival,
 *  so Back to a finished step stays put. Returns whether it has now been seen waiting. */
export function buildStepMove(seenWaiting: boolean, state: { complete: boolean; waiting: boolean }): { seenWaiting: boolean; advance: boolean } {
  if (state.waiting) return { seenWaiting: true, advance: false };
  return { seenWaiting, advance: state.complete && seenWaiting };
}

/** Where a step happens, once the run has what it needs: a draft, a revision or an account. */
export function stepPath(step: TourStep, progress: TourProgress): string | undefined {
  if (step.screen.startsWith('studio:')) {
    const section = step.screen.slice('studio:'.length);
    if (section === 'revision') return progress.revision ? studioPaths.revision(progress.revision) : undefined;
    if (!progress.draftId) return undefined;
    return studioPaths.draft(progress.draftId, section === 'publish' ? undefined : section as SectionId);
  }
  return progress.accountId ? screenPath(progress.accountId, step) : undefined;
}

/** Whether a hash shows `path` itself or something under it: a sub-path or a query, never a longer id that merely starts the same. */
export const showsPath = (hash: string, path: string) => hash.startsWith(path) && ['', '/', '?'].includes(hash.charAt(path.length));

/** Whether a hash shows the given draft (any section of it), not another draft whose id merely starts the same. */
export function onDraft(hash: string, draftId: string | undefined): boolean {
  return !!draftId && showsPath(hash, studioPaths.draft(draftId));
}

/** Whether a hash shows a run's revision view or the opening form for that revision: the only screens its open step plays on. */
export const onRevision = (hash: string, revision: string) =>
  [studioPaths.revision(revision), openingPath(revision), openingPath(encodeURIComponent(revision))].some(path => showsPath(hash, path));

/** The index of a studio tour's publish step, or -1. */
export const publishIndex = (steps: readonly TourStep[]) =>
  steps.findIndex(step => (step.action as { kind?: string } | undefined)?.kind === 'publish');

/** The index of a studio tour's open step, or -1. */
const openIndex = (steps: readonly TourStep[]) =>
  steps.findIndex(step => (step.action as { kind?: string } | undefined)?.kind === 'open');

/** Whether Back is open from step `index`. Once a studio run has published, the draft is gone, so Back stops after the
 *  publish step; once it has opened its account, Back stops after the open step, which would open another. */
export const canGoBack = (steps: readonly TourStep[], index: number, published: boolean, opened = false) =>
  index > 0 && !(published && index - 1 <= publishIndex(steps)) && !(opened && index - 1 <= openIndex(steps));

export function fillText(step: TourStep): string {
  const values = step.values ?? {};
  return step.text.replace(/\{(\w+)\}/g, (whole, name: string) => values[name] ?? whole);
}

const normal = (text: string) => {
  const [whole, fraction = ''] = text.split('.');
  const trimmed = fraction.replace(/0+$/, '');
  return trimmed ? whole + '.' + trimmed : whole;
};

export function meetsExpectation(step: TourStep, before: AccountResource, after: AccountResource): boolean {
  const expect = step.expect;
  if (!expect) return true;
  const positions = after.snapshot.positions;
  for (const [name, value] of Object.entries(expect.positions ?? {})) {
    const found = positions.find(position => position.name === name);
    if (!found || normal(found.amount) !== normal(value)) return false;
  }
  const rowsOf = (account: AccountResource) => account.snapshot.mode === 'live' ? account.snapshot.postings : [];
  const added = rowsOf(after).slice(rowsOf(before).length);
  for (const [name, count] of Object.entries(expect.new_postings ?? {})) {
    const actual = added.filter(row => name === 'adjustment' ? row.adjustment : row.type === name).length;
    if (actual !== count) return false;
  }
  const scheduled = 'instalments' in after.snapshot ? after.snapshot.instalments ?? [] : [];
  for (const [date, amount] of Object.entries(expect.instalments ?? {})) {
    const row = scheduled.find(candidate => candidate.date === date);
    if (!row || normal(row.amount) !== normal(amount)) return false;
  }
  return true;
}

export function readProgress(storage: Storage): TourProgress | undefined {
  try {
    const value = JSON.parse(storage.getItem(TOUR_KEY) ?? 'null') as Partial<TourProgress> | null;
    if (!value || typeof value.tourId !== 'string' || typeof value.step !== 'number') return undefined;
    if (typeof value.accountId !== 'string' && typeof value.draftId !== 'string') return undefined;
    const progress: TourProgress = { tourId: value.tourId, step: value.step };
    for (const key of ['accountId', 'draftId', 'lineage', 'revision'] as const) {
      if (typeof value[key] === 'string') progress[key] = value[key];
    }
    if (value.controls && typeof value.controls === 'object') progress.controls = value.controls;
    return progress;
  } catch { return undefined; }
}

export function writeProgress(storage: Storage, progress: TourProgress | undefined) {
  if (progress) storage.setItem(TOUR_KEY, JSON.stringify(progress));
  else storage.removeItem(TOUR_KEY);
}
