import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AccountHttpError, type AccountApi, type AccountTypeDisplay, type CalendarRevision, type Diagnostic, type PublishedAccountType,
} from '../../../account-api';
import type { Configuration } from '../../../lib/configuration-doc';
import { draftNames, engineNamesOf, prune, same, type EngineNames, type Presentation } from '../../../lib/presentation-doc';
import { assembleDraft } from '../../../lib/studio-assemble';
import type { Draft } from '../../../lib/studio-drafts';
import { draftStore } from '../drafts-context';
import { draftSession, usePublishing } from '../draft-session';
import { describeFailure } from '../../../lib/studio-describe';
import { useCalendarRevisions } from './use-calendar-revisions';

export interface DraftValidation {
  state: 'idle' | 'running' | 'valid' | 'invalid' | 'unreachable';
  diagnostics: Diagnostic[];
  /** The error code of the describe response. `presentation_invalid` means the pointers are relative to the presentation document. */
  code?: string;
  display?: AccountTypeDisplay;
  names?: EngineNames;
  /** The inputs this result was produced for. */
  input?: { configuration: Configuration; presentation: Presentation | undefined };
}

export interface DraftState {
  draft?: Draft; missing: boolean; base?: PublishedAccountType; baseMissing: boolean;
  /** The base revision could not be loaded for a reason that may pass (not a 404); `retryBase` asks again. */
  baseFailed: boolean; retryBase(): void;
  calendars: Record<string, CalendarRevision>; assembled?: Configuration;
  validation: DraftValidation;
  saved: boolean;
  /** A change could not be saved because the draft is no longer stored: another tab published or removed it. */
  lost: boolean;
  /** A publish of this draft is running, started here or in a workspace since left: the draft cannot be changed until it ends. */
  publishing: boolean;
  /** The last save failed (e.g. storage is full); the change is kept and `retrySave` tries again. */
  saveFailed: boolean;
  /** Saves a pending change now; false when storage refused it (the change stays pending). */
  retrySave(): boolean;
  /** Autosaves after 300 ms and on `pagehide`. */
  update(change: (draft: Draft) => Draft): void;
  validateNow(): Promise<void>;
  /** Saves at once, e.g. after a publish failure changed the draft. Accepts a function of the latest draft. */
  replace(next: Draft | ((d: Draft) => Draft)): void;
}

const SAVE_DELAY = 300;
const VALIDATE_DELAY = 800;

async function describeDraft(api: AccountApi, configuration: Configuration, presentation: Presentation | undefined): Promise<DraftValidation> {
  const sent = presentation && prune(presentation);
  try {
    const { descriptor, display } = await api.describeType(configuration, sent);
    return { state: 'valid', diagnostics: [], display, names: engineNamesOf(descriptor, display) };
  } catch (failure) {
    const outcome = describeFailure(failure);
    if (outcome.state === 'unreachable') return { state: 'unreachable', diagnostics: [] };
    const invalid: DraftValidation = { ...outcome, names: draftNames(configuration) };
    if (!sent) return invalid;
    try {
      // The configuration alone still tells the sections which names exist.
      const bare = await api.describeType(configuration);
      return { ...invalid, display: bare.display, names: engineNamesOf(bare.descriptor, bare.display) };
    } catch { return invalid; }
  }
}

/** Describes the draft 800 ms after it last changed; `now` does it at once. */
function useValidation(api: AccountApi, configuration: Configuration | undefined, presentation: Presentation | undefined) {
  const [result, setResult] = useState<DraftValidation>({ state: 'idle', diagnostics: [] });
  const request = useRef(0);
  const latest = useRef({ configuration, presentation });
  latest.current = { configuration, presentation };
  // Inputs are rebuilt on every render, so only a real change starts a new request.
  const [stable, setStable] = useState({ configuration, presentation });
  useEffect(() => {
    setStable(previous => same(previous.configuration, configuration) && same(previous.presentation, presentation)
      ? previous : { configuration, presentation });
  }, [configuration, presentation]);

  const run = useCallback(async () => {
    const id = ++request.current;
    const { configuration: config, presentation: doc } = latest.current;
    setResult(previous => ({ ...previous, state: 'running' }));
    // Bound calendars still loading: there is nothing to describe yet.
    if (!config) return;
    const next = await describeDraft(api, config, doc);
    if (id === request.current) setResult({ ...next, input: { configuration: config, presentation: doc } });
  }, [api]);

  useEffect(() => {
    setResult(previous => ({ ...previous, state: 'running' }));
    const timer = setTimeout(() => void run(), VALIDATE_DELAY);
    return () => { clearTimeout(timer); request.current += 1; };
  }, [stable, run]);

  // A result describes the inputs it was made for: once they have changed it no longer says whether the draft is sound.
  const current = !result.input || (!!configuration && same(result.input.configuration, configuration) && same(result.input.presentation, presentation));
  return { result: current || (result.state !== 'valid' && result.state !== 'invalid') ? result : { ...result, state: 'running' as const }, now: run };
}

export function useDraft(api: AccountApi, id: string): DraftState {
  const [draft, setDraft] = useState(() => draftStore.get(id));
  const latest = useRef(draft);
  const pending = useRef<Draft | undefined>(undefined);
  const [saved, setSaved] = useState(true);
  const [saveFailed, setSaveFailed] = useState(false);
  const [lost, setLost] = useState(false);
  const [base, setBase] = useState<PublishedAccountType>();
  const [baseMissing, setBaseMissing] = useState(false);
  const [baseFailed, setBaseFailed] = useState(false);
  const [baseAttempt, setBaseAttempt] = useState(0);
  const retryBase = useCallback(() => setBaseAttempt(n => n + 1), []);
  const { revisions: calendars, failed: failedCalendars, retry: retryCalendars } =
    useCalendarRevisions(api, draft?.bindings.map(binding => binding.revision).filter(Boolean) ?? []);

  const flush = useCallback((): boolean => {
    const next = pending.current;
    pending.current = undefined;
    // A draft discarded since the change must not come back.
    if (next && draftStore.get(next.id)) {
      try { draftStore.save(next); setSaved(true); setSaveFailed(false); }
      catch { pending.current ??= next; setSaveFailed(true); return false; }
    } else if (next) setLost(true);
    return true;
  }, []);
  useEffect(() => {
    const timer = setTimeout(() => void flush(), SAVE_DELAY);
    return () => clearTimeout(timer);
  }, [draft, flush]);
  useEffect(() => {
    const onHide = () => void flush();
    addEventListener('pagehide', onHide);
    return () => { flush(); removeEventListener('pagehide', onHide); };
  }, [flush]);

  const baseRevision = draft?.base_revision;
  useEffect(() => {
    setBase(undefined); setBaseMissing(false); setBaseFailed(false);
    if (!baseRevision) return;
    let active = true;
    api.getType(baseRevision).then(found => { if (active) setBase(found); })
      .catch(failure => {
        if (!active) return;
        if (failure instanceof AccountHttpError && failure.status === 404) setBaseMissing(true);
        else setBaseFailed(true);
      });
    return () => { active = false; };
  }, [api, baseRevision, baseAttempt]);

  const assembled = useMemo(() => draft && assembleDraft(draft, calendars), [draft, calendars]);
  const validation = useValidation(api, assembled, draft?.presentation);

  // While the draft is being published nothing changes it. When the publish ends, the stored draft (the outcome) is what this shows.
  const locked = usePublishing(id);
  const wasLocked = useRef(false);
  useEffect(() => {
    if (wasLocked.current && !locked) {
      const fresh = draftStore.get(id);
      if (fresh) { latest.current = fresh; pending.current = undefined; setDraft(fresh); setSaved(true); setSaveFailed(false); }
    }
    wasLocked.current = locked;
  }, [locked, id]);
  const update = useCallback((change: (d: Draft) => Draft) => {
    const current = latest.current;
    if (!current || draftSession.isPublishing(current.id)) return;
    const next = change(current);
    latest.current = next; pending.current = next;
    setDraft(next); setSaved(false);
  }, []);
  /** Saves at once. Pass a function to build the next draft from the latest one, including edits not yet autosaved. */
  const replace = useCallback((next: Draft | ((d: Draft) => Draft)) => {
    const current = latest.current;
    if (typeof next === 'function' && !current) return;
    const wanted = typeof next === 'function' ? next(current!) : next;
    try {
      const stored = draftStore.save(wanted);
      latest.current = stored; pending.current = undefined;
      setDraft(stored); setSaved(true); setSaveFailed(false);
    } catch {
      // Storage refused it: the change stays on screen and pending, and the bar offers a retry.
      latest.current = wanted; pending.current = wanted;
      setDraft(wanted); setSaved(false); setSaveFailed(true);
    }
  }, []);

  // The catalog shows this status without describing every draft, so a settled validation is written into the draft.
  const settled = validation.result.state === 'valid' || validation.result.state === 'invalid' ? validation.result.state : undefined;
  const problems = validation.result.diagnostics.length;
  useEffect(() => {
    if (!settled) return;
    const count = settled === 'valid' ? 0 : problems;
    const current = latest.current?.last_validation;
    if (current?.state === settled && current.count === count) return;
    // Recording a result is not an edit: it neither marks the draft unsaved nor changes its updated_at.
    const value = { state: settled, count };
    const record = (d: Draft): Draft => ({ ...d, last_validation: value });
    if (!latest.current) return;
    latest.current = record(latest.current);
    if (pending.current) pending.current = record(pending.current);
    setDraft(latest.current);
    // Only a convenience for the catalog: a full disk must not take the workspace down.
    try { draftStore.recordValidation(latest.current.id, value); } catch { /* recorded again on the next result */ }
  }, [settled, problems]);

  // A bound calendar that cannot be fetched means the draft can never be assembled: say so rather than wait.
  const unreachable = !assembled && failedCalendars.length > 0;
  const validateNow = useCallback(async () => { retryCalendars(); await validation.now(); }, [retryCalendars, validation.now]);
  return {
    draft, missing: !draft, base, baseMissing, baseFailed, retryBase, calendars, assembled, saved, lost, publishing: locked, saveFailed, retrySave: flush, update, replace, validateNow,
    validation: unreachable ? { state: 'unreachable' as const, diagnostics: [] } : validation.result,
  };
}
