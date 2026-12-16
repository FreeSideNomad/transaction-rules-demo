import { useContext, useEffect, useMemo, useState } from 'react';
import { asConfiguration, configurationProblem, type Configuration } from '../../../lib/configuration-doc';
import { prune, same, type Presentation } from '../../../lib/presentation-doc';
import { assembleDraft } from '../../../lib/studio-assemble';
import { duplicateNameProblem, lineageOf, type Draft } from '../../../lib/studio-drafts';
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

function JsonPane({ title, path, value, editable, busy, hint, pending, setPending, check, apply }: {
  title: string; path: '/configuration' | '/presentation'; value: unknown; editable: boolean; busy?: boolean; hint?: string;
  /** Text typed and not applied yet; it lives in the draft so it survives a change of section. */
  pending: string | undefined; setPending: (text: string | undefined) => void;
  check: (value: Record<string, unknown>) => string | undefined; apply: (value: Record<string, unknown>) => void;
}) {
  const shown = useMemo(() => JSON.stringify(value ?? {}, null, 2), [value]);
  const [copyFailed, setCopyFailed] = useState(false);
  const parsed = pending === undefined ? undefined : parse(pending, check);
  const problem = parsed && 'problem' in parsed ? parsed.problem : undefined;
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
      onClick={() => setPending(shown)}>Edit JSON (advanced)</Button>}
  </>}>
    {hint && <p className="studio-json-hint">{hint}</p>}
    {reported.map((d, i) => <p key={i} className="field-error studio-json-hint">{d.message}</p>)}
    {copyFailed && <p role="status" className="studio-empty">Couldn't copy. Select the text and copy it yourself.</p>}
    {pending === undefined
      ? <pre className="mono studio-json" tabIndex={0}>{shown}</pre>
      : <div className="studio-json-edit">
        <textarea className="mono studio-json" aria-label={title.replace('JSON', 'JSON text')} spellCheck={false} rows={18} value={pending}
          onChange={event => setPending(event.target.value)} />
        {problem && <p role="alert" className="notice error">{problem}</p>}
        <div className="studio-json-actions">
          <Button type="button" disabled={!!problem} onClick={() => { if (parsed && 'value' in parsed) apply(parsed.value); }}>Apply</Button>
          <Button type="button" variant="outline" onClick={() => setPending(undefined)}>Revert</Button>
        </div>
      </div>}
  </SectionCard>;
}

const withPending = (d: Draft, kind: Kind, text: string | undefined): Draft => {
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
  useEffect(() => {
    if (!naming) return;
    let active = true;
    api.listTypes().then(list => { if (active) setLineages(list.map(type => type.lineage)); }, () => undefined);
    return () => { active = false; };
  }, [api, naming]);

  const checkConfiguration = (value: Record<string, unknown>): string | undefined => {
    const shape = configurationProblem(value);
    if (shape) return shape;
    if (draft && value.name !== undefined && value.name !== draft.configuration.name) {
      if (draft.origin === 'edit') return 'The name is the lineage and cannot change on an edit draft.';
      if (typeof value.name !== 'string') return 'The name must be text.';
      if (!lineages) return 'Checking the names that exist…';
      const taken = duplicateNameProblem(value.name, [...lineages, ...draftStore.list().filter(d => d.id !== draft.id && d.origin !== 'edit').map(lineageOf).filter(Boolean)]);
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
