import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AccountHttpError, type AccountApi, type AccountResource, type Tour, type TourStep } from '../../account-api';
import { meetsExpectation, readProgress, writeProgress, type TourProgress } from '../../lib/tour';
import { configuredAccountPath } from '../account-paths';

export type ActiveTour = {
  tour: Tour; step: TourStep; index: number; accountId: string;
  next(): void; back(): void; exit(): void; reset(): Promise<void>;
  /** Called by the account screen after an action is applied to the tour account. */
  applied(before: AccountResource, after: AccountResource): void;
  mismatch: boolean; missing: boolean; continueAnyway(): void;
  prefill: { control: string; values: Record<string, string> } | undefined;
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

/** A count that goes up whenever the tour account may have gone: the workspace was replaced, or the visitor came back to the account. */
function useAccountRecheck(accountId: string | undefined) {
  const [count, setCount] = useState(0);
  useEffect(() => {
    if (!accountId) return;
    const bump = () => setCount(value => value + 1);
    const onHash = () => { if (location.hash.startsWith(configuredAccountPath(accountId))) bump(); };
    addEventListener(WORKSPACE_REPLACED, bump);
    addEventListener('hashchange', onHash);
    return () => { removeEventListener(WORKSPACE_REPLACED, bump); removeEventListener('hashchange', onHash); };
  }, [accountId]);
  return count;
}

const screenPath = (accountId: string, screen: TourStep['screen']) =>
  configuredAccountPath(accountId) + (screen === 'history' ? '' : '/' + screen);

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
  const recheck = useAccountRecheck(accountId);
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

  // Only the loaded tour that matches the stored progress counts: a reset briefly holds the old one.
  const current = tour && tour.id === tourId ? tour : undefined;
  const step = current && progress ? current.steps[progress.step] : undefined;

  // Each step routes to its screen.
  const target = step && accountId ? screenPath(accountId, step.screen) : undefined;
  useEffect(() => {
    if (target && location.hash !== target) location.hash = target;
  }, [target]);

  const start = useCallback(async (id: string) => {
    const account = await api.openTourAccount(id);
    save({ tourId: id, accountId: account.id, step: 0 });
  }, [api, save]);

  const active = useMemo<ActiveTour | undefined>(() => {
    if (!current || !progress || !step) return undefined;
    // This step's callbacks act only while it is still the saved progress. An action applied after
    // Exit, Reset or another move (a step that was playing, a dialog still open) changes nothing.
    const isCurrent = () => latest.current?.accountId === progress.accountId && latest.current.step === progress.step;
    const go = (index: number) => {
      if (!isCurrent()) return;
      if (index >= current.steps.length) { save(undefined); return; }
      save({ ...progress, step: Math.max(0, index) });
    };
    return {
      tour: current, step, index: progress.step, accountId: progress.accountId, mismatch, missing,
      next: () => go(progress.step + 1),
      back: () => go(progress.step - 1),
      exit: () => save(undefined),
      // Open the fresh account first, so a failure leaves the old one in place.
      reset: async () => {
        const previous = progress.accountId;
        const old = await api.getAccount(previous).catch(() => undefined);
        try { await start(current.id); }
        catch (failure) { throw new Error('The scenario could not reset: ' + message(failure)); }
        // The fresh account is open by now. An old one already gone is fine; any other failure is reported.
        if (old) await api.deleteAccount(previous, old.record.revision).catch(failure => {
          if (!notFound(failure)) throw new Error('The scenario restarted, but the old tour account could not be deleted: ' + message(failure));
        });
      },
      applied: (before, after) => {
        if (!step.action || !isCurrent()) return;
        if (meetsExpectation(step, before, after)) go(progress.step + 1);
        else setMismatch(true);
      },
      continueAnyway: () => go(progress.step + 1),
      prefill: step.control && step.values ? { control: step.control, values: step.values } : undefined,
    };
  }, [current, progress, step, mismatch, missing, save, start, api]);

  const exit = useCallback(() => save(undefined), [save]);
  const failure = progress ? tourFailure ?? accountFailure : undefined;
  const value = useMemo<TourContext>(() => ({ start, active, failure, exit }), [start, active, failure, exit]);
  return <Context.Provider value={value}>{children}</Context.Provider>;
}
