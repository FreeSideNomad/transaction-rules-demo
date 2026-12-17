import { useEffect, useRef } from 'react';
import type { OpeningForm } from '../../account-api';
import type { SectionId } from '../../lib/studio-diagnostics';
import { onTestReset } from '../../lib/test-reset';

/**
 * What a guided tour can ask the Studio to do. Each one is a thin handler a Studio component registers; it goes through
 * the same state setters as the component's controls and resolves once the UI has settled (draft saved, validation done,
 * comparison shown, hash changed).
 */
export type StudioDrivers = {
  duplicate(lineage: string, name: string, label: string): Promise<string>;   // resolves with the draft id once the workspace shows
  openSection(section: SectionId): Promise<void>;
  setRateTier(table: string, date: string, tier: number, field: 'from' | 'to' | 'rate', value: string): Promise<void>;
  addEffectiveDate(table: string, date: string): Promise<void>;
  setRuleAmount(rule: string, expression: string): Promise<void>;
  toggleHoliday(calendar: string, date: string): Promise<void>;
  validate(): Promise<'valid' | 'invalid'>;
  compare(form: OpeningForm, through?: string): Promise<void>;
  publish(note?: string): Promise<string>;   // the new revision id
  openAccount(): Promise<void>;
};

let wait = 10_000;
/** How long a call waits for its handler; tests shorten it. */
export function setDriverWait(ms: number) { wait = ms; }
const handlers: { [K in keyof StudioDrivers]?: StudioDrivers[K] } = {};
// A wait still polling when tests reset ends there (the app never resets): it must not run a later test's handler.
let generation = 0;
onTestReset(() => { wait = 10_000; generation += 1; for (const name of Object.keys(handlers) as (keyof StudioDrivers)[]) delete handlers[name]; });

/** Registers the handler of a driver and returns the function that removes it; a later registration replaces an earlier one. */
export function registerDriver<K extends keyof StudioDrivers>(name: K, run: StudioDrivers[K]): () => void {
  handlers[name] = run;
  return () => { if (handlers[name] === run) delete handlers[name]; };
}

/** Registers a handler for as long as the component is mounted. It always calls the latest `run`, so it can read current props and state. */
export function useDriver<K extends keyof StudioDrivers>(name: K, run: StudioDrivers[K]) {
  const latest = useRef(run);
  latest.current = run;
  useEffect(() => registerDriver(name, ((...args: unknown[]) => (latest.current as (...a: unknown[]) => unknown)(...args)) as StudioDrivers[K]), [name]);
}

/** Polls once a frame (a timer where there is no animation frame, or the page is hidden) until `check` passes; rejects after `timeout` ms. */
export function settled(check: () => boolean, timeout = wait): Promise<void> {
  return new Promise((resolve, reject) => {
    const started = Date.now();
    const born = generation;
    const poll = () => {
      if (born !== generation) return reject(new Error('The wait ended with the test that started it.'));
      let ready = false;
      try { ready = check(); } catch (failure) { return reject(failure); }
      if (ready) return resolve();
      if (Date.now() - started >= timeout) return reject(new Error(`Timed out after ${timeout} ms`));
      let next = false;
      const again = () => { if (!next) { next = true; poll(); } };
      if (typeof requestAnimationFrame === 'function') requestAnimationFrame(again);
      setTimeout(again, typeof requestAnimationFrame === 'function' ? 50 : 16);
    };
    poll();
  });
}

const call = <K extends keyof StudioDrivers>(name: K) => (async (...args: unknown[]) => {
  try { await settled(() => handlers[name] !== undefined, wait); }
  catch { throw new Error(`The "${name}" driver is not available: the part of the Studio that handles it is not on screen (waited ${wait / 1000} s).`); }
  return (handlers[name] as (...a: unknown[]) => unknown)(...args);
}) as StudioDrivers[K];

/** Each call waits up to 10 s for its handler to be registered, then calls it. */
export const studioDrivers: StudioDrivers = {
  duplicate: call('duplicate'), openSection: call('openSection'), setRateTier: call('setRateTier'), addEffectiveDate: call('addEffectiveDate'),
  setRuleAmount: call('setRuleAmount'), toggleHoliday: call('toggleHoliday'), validate: call('validate'), compare: call('compare'),
  publish: call('publish'), openAccount: call('openAccount'),
};

declare global { interface Window { __studioDrivers?: StudioDrivers; __studioDriverWait?: typeof setDriverWait } }

// For the tour specs and the e2e suite only: the production Pages build never carries the global.
if (typeof window !== 'undefined' && (import.meta.env.MODE === 'e2e' || import.meta.env.DEV)) { window.__studioDrivers = studioDrivers; window.__studioDriverWait = setDriverWait; }
