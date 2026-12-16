import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { AccountApi, AccountResource, Tour, TourStep } from '../../account-api';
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
export type TourContext = { start(tourId: string): Promise<void>; active?: ActiveTour };

const Context = createContext<TourContext>({ start: async () => { throw new Error('No TourProvider'); } });
export const useTour = () => useContext(Context);

const screenPath = (accountId: string, screen: TourStep['screen']) =>
  configuredAccountPath(accountId) + (screen === 'history' ? '' : '/' + screen);

export function TourProvider({ api, children }: { api: AccountApi; children: ReactNode }) {
  const [progress, setProgress] = useState<TourProgress | undefined>(() => readProgress(localStorage));
  const [tour, setTour] = useState<Tour>();
  const [mismatch, setMismatch] = useState(false);
  const [missing, setMissing] = useState(false);

  const save = useCallback((next: TourProgress | undefined) => {
    writeProgress(localStorage, next);
    setProgress(next);
    setMismatch(false);
  }, []);

  const tourId = progress?.tourId, accountId = progress?.accountId;
  useEffect(() => {
    if (!tourId) { setTour(undefined); return; }
    let active = true;
    void api.getTour(tourId).then(value => { if (active) setTour(value); })
      .catch(() => { if (active) save(undefined); });
    return () => { active = false; };
  }, [api, tourId, save]);

  useEffect(() => {
    setMissing(false);
    if (!accountId) return;
    let active = true;
    // A tour account that was deleted elsewhere is offered a reset.
    void api.getAccount(accountId).catch(() => { if (active) setMissing(true); });
    return () => { active = false; };
  }, [api, accountId]);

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
    const go = (index: number) => {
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
        await start(current.id);
        if (old) await api.deleteAccount(previous, old.record.revision).catch(() => undefined);
      },
      applied: (before, after) => {
        if (!step.action) return;
        if (meetsExpectation(step, before, after)) go(progress.step + 1);
        else setMismatch(true);
      },
      continueAnyway: () => go(progress.step + 1),
      prefill: step.control && step.values ? { control: step.control, values: step.values } : undefined,
    };
  }, [current, progress, step, mismatch, missing, save, start, api]);

  const value = useMemo<TourContext>(() => ({ start, active }), [start, active]);
  return <Context.Provider value={value}>{children}</Context.Provider>;
}
