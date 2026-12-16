import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AccountHttpError, type AccountApi, type AccountTypeDisplay, type CalendarRevision, type Diagnostic, type PublishedAccountType,
} from '../../../account-api';
import type { Configuration } from '../../../lib/configuration-doc';
import { draftNames, engineNamesOf, prune, same, type EngineNames, type Presentation } from '../../../lib/presentation-doc';
import { assembleDraft } from '../../../lib/studio-assemble';
import type { Draft } from '../../../lib/studio-drafts';
import { draftStore } from '../drafts-context';
import { describePublishFailure } from '../publish-failure';
import { useCalendarRevisions } from './use-calendar-revisions';

export interface DraftValidation {
  state: 'idle' | 'running' | 'valid' | 'invalid' | 'unreachable';
  diagnostics: Diagnostic[];
  /** The error code of the describe response. `presentation_invalid` means the pointers are relative to the presentation document. */
  code?: string;
  display?: AccountTypeDisplay;
  names?: EngineNames;
}

export interface DraftState {
  draft?: Draft; missing: boolean; base?: PublishedAccountType; baseMissing: boolean;
  calendars: Record<string, CalendarRevision>; assembled?: Configuration;
  validation: DraftValidation;
  saved: boolean;
  /** Autosaves after 300 ms and on `pagehide`. */
  update(change: (draft: Draft) => Draft): void;
  validateNow(): Promise<void>;
  /** Saves at once, e.g. after a publish failure changed the draft. */
  replace(next: Draft): void;
}

const SAVE_DELAY = 300;
const VALIDATE_DELAY = 800;

async function describeDraft(api: AccountApi, configuration: Configuration, presentation: Presentation | undefined): Promise<DraftValidation> {
  const sent = presentation && prune(presentation);
  try {
    const { descriptor, display } = await api.describeType(configuration, sent);
    return { state: 'valid', diagnostics: [], display, names: engineNamesOf(descriptor, display) };
  } catch (failure) {
    // Anything but an answer from the engine means it could not be asked.
    if (!(failure instanceof AccountHttpError)) return { state: 'unreachable', diagnostics: [] };
    const failed = describePublishFailure(failure);
    const diagnostics = failed.diagnostics.length ? failed.diagnostics
      : [{ path: '/configuration', code: failure.code, message: failed.message }];
    const invalid: DraftValidation = { state: 'invalid', diagnostics, code: failure.code, names: draftNames(configuration) };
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
    if (id === request.current) setResult(next);
  }, [api]);

  useEffect(() => {
    setResult(previous => ({ ...previous, state: 'running' }));
    const timer = setTimeout(() => void run(), VALIDATE_DELAY);
    return () => { clearTimeout(timer); request.current += 1; };
  }, [stable, run]);

  return { result, now: run };
}

export function useDraft(api: AccountApi, id: string): DraftState {
  const [draft, setDraft] = useState(() => draftStore.get(id));
  const latest = useRef(draft);
  const pending = useRef<Draft | undefined>(undefined);
  const [saved, setSaved] = useState(true);
  const [base, setBase] = useState<PublishedAccountType>();
  const [baseMissing, setBaseMissing] = useState(false);
  const calendars = useCalendarRevisions(api, draft?.bindings.map(binding => binding.revision) ?? []);

  const flush = useCallback(() => {
    const next = pending.current;
    pending.current = undefined;
    // A draft discarded since the change must not come back.
    if (next && draftStore.get(next.id)) { draftStore.save(next); setSaved(true); }
  }, []);
  useEffect(() => {
    const timer = setTimeout(flush, SAVE_DELAY);
    return () => clearTimeout(timer);
  }, [draft, flush]);
  useEffect(() => {
    addEventListener('pagehide', flush);
    return () => { flush(); removeEventListener('pagehide', flush); };
  }, [flush]);

  const baseRevision = draft?.base_revision;
  useEffect(() => {
    setBase(undefined); setBaseMissing(false);
    if (!baseRevision) return;
    let active = true;
    api.getType(baseRevision).then(found => { if (active) setBase(found); })
      .catch(failure => { if (active && failure instanceof AccountHttpError && failure.status === 404) setBaseMissing(true); });
    return () => { active = false; };
  }, [api, baseRevision]);

  const assembled = useMemo(() => draft && assembleDraft(draft, calendars), [draft, calendars]);
  const validation = useValidation(api, assembled, draft?.presentation);

  const update = useCallback((change: (d: Draft) => Draft) => {
    const current = latest.current;
    if (!current) return;
    const next = change(current);
    latest.current = next; pending.current = next;
    setDraft(next); setSaved(false);
  }, []);
  const replace = useCallback((next: Draft) => {
    const stored = draftStore.save(next);
    latest.current = stored; pending.current = undefined;
    setDraft(stored); setSaved(true);
  }, []);

  return {
    draft, missing: !draft, base, baseMissing, calendars, assembled, validation: validation.result,
    validateNow: validation.now, saved, update, replace,
  };
}
