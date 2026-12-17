import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AccountHttpError, type AccountApi, type AccountResource, type Tour, type TourStep } from '../../account-api';
import { canGoBack, completesOnApply, expectsRefusal, meetsExpectation, stepPath, readProgress, writeProgress, type TourProgress } from '../../lib/tour';
import { actionIds, canonical, constraintReason, type ChecklistItem, type Piece } from '../../lib/studio-pieces';
import { studioPaths } from '../studio/studio-routes';
import { configuredAccountPath } from '../account-paths';
import { draftStore } from '../studio/drafts-context';
import { draftSession } from '../studio/draft-session';
import { liveStep, startStudioRun, useStudioStep } from './studio-run';

export type ActiveTour = {
  tour: Tour; step: TourStep; index: number; kind: 'account' | 'studio';
  accountId?: string; draftId?: string;
  /** A studio run's published revision, once it has one. */
  revision?: string;
  next(): void; back(): void; exit(): void; reset(): Promise<void>;
  /** Whether Back is open: never past a studio run's publish once it has published, as the draft is gone. */
  canBack: boolean;
  /** Routes back to this step's screen, and whether the page shows it now (its query aside). */
  home(): void; atHome(): boolean;
  /** Called by the account screen after an action is applied to the tour account. */
  applied(before: AccountResource, after: AccountResource): void;
  mismatch: boolean; missing: boolean; continueAnyway(): void;
  prefill: { control: string; values: Record<string, string> } | undefined;
  /** The account dialog's error: a step that expects this refusal moves on. */
  refused(message: string): void;
  /** The step's anchor, with a studio tour's `action:<key>` turned into the published action's anchor. */
  anchor: string;
  /** A build step's pieces, ticked from the draft; a checkpoint's validity (undefined while checking). */
  checklist?: ChecklistItem[]; valid?: boolean;
};
export type TourContext = {
  start(tourId: string): Promise<void>; active?: ActiveTour;
  /** Why the stored tour or its account could not load, when the cause may pass (a locked workspace, a worker error). */
  failure?: string; exit(): void;
};

const Context = createContext<TourContext>({ start: async () => { throw new Error('No TourProvider'); }, exit: () => undefined });

// Only a definite 404 means the tour or its account is gone. Anything else may pass, so progress stays.
const notFound = (failure: unknown) => failure instanceof AccountHttpError && failure.status === 404;
const message = (failure: unknown) => failure instanceof Error ? failure.message : String(failure);
const loadFailure = (failure: unknown) => 'The tour could not load: ' + message(failure);
export const useTour = () => useContext(Context);

// A workspace reset or import replaces every account, the tour's included.
const WORKSPACE_REPLACED = 'workspace-replaced';
export const announceWorkspaceReplaced = () => dispatchEvent(new Event(WORKSPACE_REPLACED));

/** A count that goes up whenever something the tour follows may have gone: the workspace was replaced, or the visitor
 *  came back to its page (`path`: the tour account, or a studio run's revision view). */
function useRecheck(path: string | undefined) {
  const [count, setCount] = useState(0);
  useEffect(() => {
    if (!path) return;
    const bump = () => setCount(value => value + 1);
    const onHash = () => { if (location.hash.startsWith(path)) bump(); };
    addEventListener(WORKSPACE_REPLACED, bump);
    addEventListener('hashchange', onHash);
    return () => { removeEventListener(WORKSPACE_REPLACED, bump); removeEventListener('hashchange', onHash); };
  }, [path]);
  return count;
}

/** The progress one step on, with what that step learned; past the last step the tour is over. */
/** A configuration without its calendars, which publishing replaces with the bound revisions' bodies. */
const fingerprint = (configuration: Record<string, unknown>) => { const { calendars: _calendars, ...rest } = configuration; return canonical(rest); };

const forward = (progress: TourProgress, tour: Tour, learned: Partial<TourProgress>): TourProgress | undefined =>
  progress.step + 1 >= tour.steps.length ? undefined : { ...progress, ...learned, step: progress.step + 1 };

export function TourProvider({ api, children }: { api: AccountApi; children: ReactNode }) {
  const [progress, setProgress] = useState<TourProgress | undefined>(() => readProgress(localStorage));
  const [tour, setTour] = useState<Tour>();
  const [mismatch, setMismatch] = useState(false);
  const [missing, setMissing] = useState(false);
  const [tourFailure, setTourFailure] = useState<string>();
  const [accountFailure, setAccountFailure] = useState<string>();

  // The progress last saved, read synchronously: a callback from an older step or tour must not save over it.
  const latest = useRef(progress);
  const save = useCallback((next: TourProgress | undefined) => {
    latest.current = next;
    writeProgress(localStorage, next);
    setProgress(next);
    setMismatch(false);
  }, []);

  const tourId = progress?.tourId, accountId = progress?.accountId;
  useEffect(() => {
    setTourFailure(undefined);
    if (!tourId) { setTour(undefined); return; }
    let active = true;
    void api.getTour(tourId).then(value => { if (active) setTour(value); }).catch(failure => {
      if (!active) return;
      if (notFound(failure)) save(undefined);
      else setTourFailure(loadFailure(failure));
    });
    return () => { active = false; };
  }, [api, tourId, save]);

  // A new tour account starts with no notice. A re-check of the same one keeps its notice until it answers.
  const checked = useRef(accountId);
  const recheck = useRecheck(accountId ? configuredAccountPath(accountId) : undefined);
  useEffect(() => {
    if (checked.current !== accountId) {
      checked.current = accountId;
      setMissing(false);
      setAccountFailure(undefined);
    }
    if (!accountId) return;
    let active = true;
    // A tour account that was deleted elsewhere is offered a reset.
    void api.getAccount(accountId).then(() => {
      if (!active) return;
      setMissing(false);
      setAccountFailure(undefined);
    }, failure => {
      if (!active) return;
      if (notFound(failure)) setMissing(true);
      else setAccountFailure(loadFailure(failure));
    });
    return () => { active = false; };
  }, [api, accountId, recheck]);

  // A studio run's published revision, between publishing and opening the account: a workspace reset or import removes it,
  // and the open step could then only time out. Only a definite 404 counts, as for the account.
  const revisionId = progress?.revision !== undefined && !accountId ? progress.revision : undefined;
  const [revisionMissing, setRevisionMissing] = useState(false);
  const revisionRecheck = useRecheck(revisionId ? studioPaths.revision(revisionId) : undefined);
  useEffect(() => {
    setRevisionMissing(false);
    if (!revisionId) return;
    let active = true;
    void api.getType(revisionId).then(() => { if (active) setRevisionMissing(false); },
      failure => { if (active && notFound(failure)) setRevisionMissing(true); });
    return () => { active = false; };
  }, [api, revisionId, revisionRecheck]);

  // Only the loaded tour that matches the stored progress counts: a reset briefly holds the old one.
  const current = tour && tour.id === tourId ? tour : undefined;
  const step = current && progress ? current.steps[progress.step] : undefined;

  // Each step routes to its screen.
  const target = step && progress ? stepPath(step, progress) : undefined;
  const publishing = (step?.action as { kind?: string } | undefined)?.kind === 'publish' && !progress?.revision;
  useEffect(() => {
    // The publish dialog's ?published=1 on the revision view already shows a query-less target.
    // Other queries (an account tour's compare?with=) still count.
    if (!target || location.hash === target || location.hash === `${target}?published=1`) return;
    // A reload after the publish dialog went to the revision view, before the tour saw it: the draft is gone,
    // and the publish check below reads the revision from this hash.
    if (publishing && progress?.draftId && !draftStore.get(progress.draftId) && location.hash.startsWith('#/studio/account-types/')) return;
    location.hash = target;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target]);

  // Each start and each Exit takes a new token. A start that finishes after a later one began, or after Exit
  // (a slow Reset), saves nothing and removes the draft or account it made.
  const token = useRef(0);
  // A caller that does work of its own before starting (a Reset's account lookup) takes its token first, so Exit
  // pressed during that work counts too.
  const begin = useCallback(async (id: string, mine = ++token.current): Promise<boolean> => {
    const started = await api.getTour(id);
    if (started.kind === 'studio') {
      const run = await startStudioRun(api, started);
      if (mine !== token.current) { draftStore.remove(run.draftId); return false; }
      save({ tourId: id, step: 0, ...run });
      return true;
    }
    const account = await api.openTourAccount(id);
    if (mine !== token.current) { await api.deleteAccount(account.id, account.revision).catch(() => undefined); return false; }
    save({ tourId: id, accountId: account.id, step: 0 });
    return true;
  }, [api, save]);
  const start = useCallback(async (id: string) => { await begin(id); }, [begin]);
  const exit = useCallback(() => { token.current++; save(undefined); }, [save]);

  const studio = current?.kind === 'studio';
  const run = useStudioStep(api, studio ? step : undefined, progress?.draftId, progress?.revision !== undefined);
  const build = (step?.build ?? []) as unknown[];
  const checkpoint = step?.expect?.valid === true;
  const ready = !!run.items && run.items.length > 0;
  const held = ready && run.items!.every(item => item.held);
  const complete = held && (!checkpoint || run.valid === true);
  // Pieces still to do, seen on this step.
  const waiting = ready && (!held || (checkpoint && run.valid === false));
  // A build step advances when it becomes complete after it was seen waiting, never on arrival: Back to a finished step stays put.
  const seenWaiting = useRef(false);
  useEffect(() => { seenWaiting.current = false; }, [progress?.step, progress?.draftId]);
  useEffect(() => {
    if (!studio || !build.length && !checkpoint) return;
    if (waiting) { seenWaiting.current = true; return; }
    if (complete && seenWaiting.current && progress && current) save(forward(progress, current, {}));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [studio, complete, waiting, progress?.step, progress?.draftId]);

  // The publish and open steps finish when the hash shows their result.
  useEffect(() => {
    if (!studio || !current || !step || !progress) return;
    const kind = (step.action as { kind?: string } | undefined)?.kind;
    if (kind !== 'publish' && kind !== 'open') return;
    let active = true;
    const check = async (event?: Event) => {
      if (kind === 'publish') {
        const draft = progress.draftId ? draftStore.get(progress.draftId) : undefined;
        // A publish running in this tab finishes by itself: it removes the draft and shows the revision view.
        // With the draft still here, only the check on arrival (after a reload) looks for a commit it missed: a page
        // change meanwhile is the visitor's own, such as publishing another draft of the same name.
        if (draft && (event || draftSession.isPublishing(draft.id))) return;
        const revision = /^#\/studio\/account-types\/([^/?]+)/.exec(location.hash)?.[1];
        // Publishing removes the draft. Without the revision view in the hash (a reload in between), the run's lineage finds it.
        // So does a reload after the engine committed the publish but before the page removed the draft: the draft is
        // still here, yet its lineage, new to this run, already has a revision, and publishing again would only be refused.
        const type = !draft && revision && revision !== 'new' ? await api.getType(decodeURIComponent(revision)).catch(() => undefined)
          : progress.lineage ? (await api.listTypes(progress.lineage).catch(() => [])).at(-1) : undefined;
        // A missed commit published this very draft, as it is still stored: the revision holds the draft's configuration
        // (the engine adds only the bound calendars), and the draft has not changed while the lineage was looked up.
        const ours = !draft || (draftStore.get(draft.id)?.updated_at === draft.updated_at && !!type
          && fingerprint(type.configuration) === fingerprint(draft.configuration as unknown as Record<string, unknown>));
        if (active && latest.current?.step === progress.step && type && type.lineage === progress.lineage && ours) {
          if (draft && draftStore.get(draft.id) && !draftSession.isPublishing(draft.id)) draftStore.remove(draft.id);
          save(forward(progress, current, { revision: type.product_revision }));
        }
      } else {
        // An account already recorded on this step is one that differed from the tour: the step waits for Continue anyway,
        // and says so again after a reload.
        if (progress.accountId) { setMismatch(true); return; }
        const id = /^#\/accounts\/detail\/([^/?]+)/.exec(location.hash)?.[1];
        if (!id) return;
        const account = await api.getAccount(decodeURIComponent(id)).catch(() => undefined);
        if (!active || !account || latest.current?.step !== progress.step || account.product.product_revision !== progress.revision) return;
        // The Studio names actions action_<k>: map each action piece's key to the id it was published with.
        const pieces = current.steps.flatMap(s => (s.build ?? []) as Piece[]);
        const controls = actionIds(pieces, account.product.display.actions);
        const learned = { accountId: account.record.id, controls };
        if (meetsExpectation(step, account.record, account.record)) { save(forward(progress, current, learned)); return; }
        // The notice shows on the open step itself, where Continue anyway moves on to the next step, not past it.
        save({ ...progress, ...learned });
        setMismatch(true);
      }
    };
    void check();
    addEventListener('hashchange', check);
    return () => { active = false; removeEventListener('hashchange', check); };
  }, [studio, current, step, progress, api, save]);

  const active = useMemo<ActiveTour | undefined>(() => {
    if (!current || !progress || !step) return undefined;
    // This step's callbacks act only while it is still the saved progress. An action applied after
    // Exit, Reset or another move (a step that was playing, a dialog still open) changes nothing.
    const isCurrent = () => latest.current?.accountId === progress.accountId && latest.current?.draftId === progress.draftId
      && latest.current?.step === progress.step;
    const live = (key: string) => progress.controls?.[key] ?? key;
    const go = (index: number) => {
      if (!isCurrent()) return;
      if (index >= current.steps.length) { save(undefined); return; }
      save({ ...progress, step: Math.max(0, index) });
    };
    return {
      tour: current, step: liveStep(step, current.kind === 'studio', progress.controls), index: progress.step, kind: current.kind, accountId: progress.accountId, draftId: progress.draftId, revision: progress.revision,
      mismatch,
      // The publish dialog removes the draft a moment before the revision view shows: that is not a lost draft.
      missing: studio && !progress.revision ? run.draftMissing && (step.action as { kind?: string } | undefined)?.kind !== 'publish'
        : studio && !progress.accountId ? revisionMissing : missing,
      anchor: current.kind === 'studio' ? step.anchor.replace(/^action:(.+)$/, (_, key: string) => 'action:' + live(key)) : step.anchor,
      checklist: run.items, valid: run.valid,
      refused: message => {
        const name = step.expect?.refused;
        if (!name || !isCurrent()) return;
        const reason = constraintReason(current, name);
        if (reason && message.includes(reason)) go(progress.step + 1);
      },
      next: () => go(progress.step + 1),
      canBack: canGoBack(current.steps, progress.step, current.kind === 'studio' && progress.revision !== undefined, current.kind === 'studio' && progress.accountId !== undefined),
      back: () => { if (canGoBack(current.steps, progress.step, current.kind === 'studio' && progress.revision !== undefined, current.kind === 'studio' && progress.accountId !== undefined)) go(progress.step - 1); },
      home: () => { const path = stepPath(step, progress); if (path && isCurrent()) location.hash = path; },
      atHome: () => { const path = stepPath(step, progress); return !!path && location.hash.split('?')[0] === path; },
      exit,
      // Open the fresh account first, so a failure leaves the old one in place.
      reset: async () => {
        if (current.kind === 'studio') {
          // The next run's draft first; then the old run's draft, once the workspace has moved on to the new one.
          const oldDraft = progress.draftId;
          let restarted: boolean;
          try { restarted = await begin(current.id); }
          catch (failure) { throw new Error('The scenario could not reset: ' + message(failure)); }
          // Exit or another start came first: the old run stays as it was left.
          if (!restarted) return;
          const fresh = latest.current?.draftId;
          if (oldDraft && fresh && oldDraft !== fresh) {
            // Removing it while the workspace still shows it would flash a lost draft: wait for the hash, for a bounded time.
            for (let waited = 0; waited < 3000 && !location.hash.startsWith(studioPaths.draft(fresh)); waited += 50) {
              await new Promise(resolve => setTimeout(resolve, 50));
            }
            draftStore.remove(oldDraft);
          }
          return;
        }
        const previous = progress.accountId ?? '';
        const mine = ++token.current;
        const old = await api.getAccount(previous).catch(() => undefined);
        let restarted: boolean;
        try { restarted = await begin(current.id, mine); }
        catch (failure) { throw new Error('The scenario could not reset: ' + message(failure)); }
        if (!restarted) return;
        // The fresh account is open by now. An old one already gone is fine; any other failure is reported.
        if (old) await api.deleteAccount(previous, old.record.revision).catch(failure => {
          if (!notFound(failure)) throw new Error('The scenario restarted, but the old tour account could not be deleted: ' + message(failure));
        });
      },
      applied: (before, after) => {
        // A step that expects a refusal stays when the action goes through: the account is no longer the tour's.
        if (expectsRefusal(step)) { if (isCurrent()) setMismatch(true); return; }
        // A preview-only step ignores other writes: the step stays, and Next still plays the forecast.
        if (!completesOnApply(step) || !isCurrent()) return;
        if (meetsExpectation(step, before, after)) go(progress.step + 1);
        else setMismatch(true);
      },
      continueAnyway: () => go(progress.step + 1),
      prefill: step.control && step.values ? { control: live(step.control), values: step.values } : undefined,
    };
  }, [current, progress, step, mismatch, missing, revisionMissing, run, studio, save, begin, exit, api]);

  const failure = progress ? tourFailure ?? accountFailure : undefined;
  const value = useMemo<TourContext>(() => ({ start, active, failure, exit }), [start, active, failure, exit]);
  return <Context.Provider value={value}>{children}</Context.Provider>;
}
