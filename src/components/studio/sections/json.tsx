import { useContext, useEffect, useMemo, useRef, useState } from 'react';
import { asConfiguration, configurationProblem, type Configuration } from '../../../lib/configuration-doc';
import { prune, same, type Presentation } from '../../../lib/presentation-doc';
import { assembleDraft } from '../../../lib/studio-assemble';
import { duplicateNameProblem, lineageOf, type Draft, type JsonPending } from '../../../lib/studio-drafts';
import { Button } from '../../ui/button';
import { draftStore } from '../drafts-context';
import { DiagnosticsContext, SectionCard } from '../ui';
import type { SectionProps } from './types';

type Kind = 'configuration' | 'presentation';
const isObject = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

/** Why this text cannot be applied, or the parsed object. */
function parse(text: string, check: (value: Record<string, unknown>) => string | undefined): { value: Record<string, unknown> } | { problem: string } {
  let value: unknown;
  try { value = JSON.parse(text); }
  catch (error) { return { problem: 'Not valid JSON: ' + (error instanceof Error ? error.message : String(error)) }; }
  if (!isObject(value)) return { problem: 'The JSON must be an object.' };
  const problem = check(value);
  return problem ? { problem } : { value };
}

const CHANGED = 'The draft changed since you started editing. Revert and edit again.';
const WRITE_AFTER_MS = 300;

function JsonPane({ title, path, value, editable, busy, hint, pending, setPending, check, apply }: {
  title: string; path: '/configuration' | '/presentation'; value: unknown; editable: boolean; busy?: boolean; hint?: string;
  /** Text typed and not applied yet; it lives in the draft so it survives a change of section. */
  pending: JsonPending | undefined; setPending: (pending: JsonPending | undefined) => void;
  check: (value: Record<string, unknown>) => string | undefined; apply: (value: Record<string, unknown>) => void;
}) {
  const shown = useMemo(() => JSON.stringify(value ?? {}, null, 2), [value]);
  const [copyFailed, setCopyFailed] = useState(false);
  // Typing goes to local state and reaches the draft after a pause, on leaving the field and on leaving the section.
  const [text, setText] = useState(pending?.text);
  const base = pending?.base;
  const latest = useRef({ text, base, setPending });
  latest.current = { text, base, setPending };
  const written = useRef(pending?.text);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const flush = () => {
    clearTimeout(timer.current);
    const { text: current, base: from, setPending: write } = latest.current;
    if (current !== undefined && from !== undefined && current !== written.current) { written.current = current; write({ text: current, base: from }); }
  };
  const type = (next: string) => { setText(next); clearTimeout(timer.current); timer.current = setTimeout(flush, WRITE_AFTER_MS); };
  useEffect(() => () => flush(), []);
  const stale = pending !== undefined && pending.base !== shown;
  const parsed = text === undefined ? undefined : parse(text, value => stale ? CHANGED : check(value));
  const problem = parsed && 'problem' in parsed ? parsed.problem : undefined;
  const leave = () => { clearTimeout(timer.current); written.current = undefined; setText(undefined); setPending(undefined); };
  // What the engine or the workspace reports at this document, apart from the note about unapplied text.
  const all = useContext(DiagnosticsContext);
  const reported = all.filter(d => d.code !== 'json_unapplied' && (path === '/configuration' ? d.path === path : d.path === '' || d.path === path));

  const copy = async () => {
    try { await navigator.clipboard.writeText(shown); setCopyFailed(false); }
    catch { setCopyFailed(true); }
  };
  const wait = busy ? 'Waiting for the calendars to load' : undefined;
  return <SectionCard title={title} actions={<>
    <Button type="button" variant="outline" size="sm" disabled={busy} title={wait} onClick={() => void copy()}>Copy</Button>
    {editable && pending === undefined && <Button type="button" variant="outline" size="sm" disabled={busy} title={wait}
      onClick={() => { written.current = shown; setText(shown); setPending({ text: shown, base: shown }); }}>Edit JSON (advanced)</Button>}
  </>}>
    {hint && <p className="studio-json-hint">{hint}</p>}
    {reported.map((d, i) => <p key={i} className="field-error studio-json-hint">{d.message}</p>)}
    {copyFailed && <p role="status" className="studio-empty">Couldn't copy. Select the text and copy it yourself.</p>}
    {text === undefined
      ? <pre className="mono studio-json" tabIndex={0}>{shown}</pre>
      : <div className="studio-json-edit">
        <textarea className="mono studio-json" aria-label={title.replace('JSON', 'JSON text')} spellCheck={false} rows={18} value={text}
          onChange={event => type(event.target.value)} onBlur={flush} />
        {stale && !problem && <p role="alert" className="notice error">{CHANGED}</p>}
        {problem && <p role="alert" className="notice error">{problem}</p>}
        <div className="studio-json-actions">
          <Button type="button" disabled={!!problem || stale} onClick={() => { if (parsed && 'value' in parsed && !stale) { clearTimeout(timer.current); written.current = undefined; setText(undefined); apply(parsed.value); } }}>Apply</Button>
          <Button type="button" variant="outline" onClick={leave}>Revert</Button>
        </div>
      </div>}
  </SectionCard>;
}

const withPending = (d: Draft, kind: Kind, text: JsonPending | undefined): Draft => {
  const { json_pending: before, ...rest } = d;
  const next = { ...before, [kind]: text };
  if (text === undefined) delete next[kind];
  return Object.keys(next).length ? { ...rest, json_pending: next } : rest;
};

export function JsonSection({ configuration, presentation, readOnly, api, draft, updateDraft, calendars, fullConfiguration }: SectionProps) {
  const bound = Boolean(draft?.bindings.length);
  // A draft's calendars come from its bindings; a revision's come with it.
  const assembled: Configuration | undefined = draft ? assembleDraft(draft, calendars) : fullConfiguration ?? configuration;
  const editable = !readOnly && !!draft && !!updateDraft;

  // A new or copied draft names a new lineage: the lineages of published types and of other drafts.
  const naming = !!draft && draft.origin !== 'edit';
  const [lineages, setLineages] = useState<string[]>();
  const [lineagesFailed, setLineagesFailed] = useState(false);
  useEffect(() => {
    if (!naming) return;
    let active = true;
    api.listTypes().then(list => { if (active) setLineages(list.map(type => type.lineage)); }, () => { if (active) setLineagesFailed(true); });
    return () => { active = false; };
  }, [api, naming]);

  const checkConfiguration = (value: Record<string, unknown>): string | undefined => {
    const shape = configurationProblem(value);
    if (shape) return shape;
    if (draft && typeof value.name !== 'string') return 'The configuration needs its name.';
    if (draft && value.name !== draft.configuration.name) {
      if (draft.origin === 'edit') return 'The name is the lineage and cannot change on an edit draft.';
      if (lineagesFailed) return "The names that exist couldn't be loaded, so the new name can't be checked. Reload and try again.";
      if (!lineages) return 'Checking the names that exist…';
      const taken = duplicateNameProblem(value.name as string, [...lineages, ...draftStore.list().filter(d => d.id !== draft.id && d.origin !== 'edit').map(lineageOf).filter(Boolean)]);
      if (taken) return taken;
    }
    if ('calendars' in value && !same(value.calendars, assembled?.calendars)) return 'The calendars differ from the ones chosen. Choose calendars in Schedules, not here.';
    return undefined;
  };
  const applyConfiguration = (value: Record<string, unknown>) => updateDraft?.(d => {
    const { calendars: _calendars, ...rest } = value;
    return withPending({ ...d, configuration: asConfiguration(bound ? rest : value) }, 'configuration', undefined);
  });
  const checkPresentation = (value: Record<string, unknown>): string | undefined =>
    'presentation_version' in value && typeof value.presentation_version !== 'number' ? 'presentation_version must be a number.' : undefined;
  const applyPresentation = (value: Record<string, unknown>) => updateDraft?.(d =>
    withPending({ ...d, presentation: prune(value as Presentation) }, 'presentation', undefined));

  return <>
    <JsonPane title="Configuration JSON" path="/configuration" value={assembled ?? configuration} editable={editable} busy={!assembled}
      hint="Calendars are chosen in Schedules; they show here but cannot be changed here."
      pending={draft?.json_pending?.configuration} setPending={text => updateDraft?.(d => withPending(d, 'configuration', text))}
      check={checkConfiguration} apply={applyConfiguration} />
    <JsonPane title="Presentation JSON" path="/presentation" value={presentation ?? {}} editable={editable}
      pending={draft?.json_pending?.presentation} setPending={text => updateDraft?.(d => withPending(d, 'presentation', text))}
      check={checkPresentation} apply={applyPresentation} />
  </>;
}
