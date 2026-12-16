import { useEffect, useMemo, useState } from 'react';
import { asConfiguration, configurationProblem } from '../../../lib/configuration-doc';
import type { Presentation } from '../../../lib/presentation-doc';
import { assembleDraft } from '../../../lib/studio-assemble';
import { Button } from '../../ui/button';
import { SectionCard } from '../ui';
import type { SectionProps } from './types';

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

function JsonPane({ title, value, editable, hint, check, apply, report }: {
  title: string; value: unknown; editable: boolean; hint?: string;
  check: (value: Record<string, unknown>) => string | undefined; apply: (value: Record<string, unknown>) => void;
  report?: (source: string, diagnostics: { path: string; code: string; message: string }[]) => void;
}) {
  const shown = useMemo(() => JSON.stringify(value ?? {}, null, 2), [value]);
  const [text, setText] = useState<string>();
  const [copyFailed, setCopyFailed] = useState(false);
  const parsed = text === undefined ? undefined : parse(text, check);
  const problem = parsed && 'problem' in parsed ? parsed.problem : undefined;
  // Text that is not applied yet is a problem for Publish: the draft does not hold it.
  const unapplied = text !== undefined;
  const path = title.startsWith('Configuration') ? '/configuration' : '/presentation';
  useEffect(() => {
    report?.('json:' + path, unapplied ? [{ path, code: 'json_unapplied', message: problem ?? 'The JSON text is not applied yet. Apply or revert it.' }] : []);
  }, [report, unapplied, problem, path]);
  useEffect(() => () => report?.('json:' + path, []), [report, path]);

  const copy = async () => {
    try { await navigator.clipboard.writeText(shown); setCopyFailed(false); }
    catch { setCopyFailed(true); }
  };
  return <SectionCard title={title} actions={<>
    <Button type="button" variant="outline" size="sm" onClick={() => void copy()}>Copy</Button>
    {editable && text === undefined && <Button type="button" variant="outline" size="sm" onClick={() => setText(shown)}>Edit JSON (advanced)</Button>}
  </>}>
    {copyFailed && <p role="status" className="studio-empty">Couldn't copy. Select the text and copy it yourself.</p>}
    {text === undefined
      ? <pre className="mono studio-json" tabIndex={0}>{shown}</pre>
      : <div className="studio-json-edit">
        <textarea className="mono studio-json" aria-label={title.replace('JSON', 'JSON text')} spellCheck={false} rows={18} value={text}
          onChange={event => setText(event.target.value)} />
        {hint && <p className="studio-json-hint">{hint}</p>}
        {problem && <p role="alert" className="notice error">{problem}</p>}
        <div className="studio-json-actions">
          <Button type="button" disabled={!!problem} onClick={() => { if (parsed && 'value' in parsed) { apply(parsed.value); setText(undefined); } }}>Apply</Button>
          <Button type="button" variant="outline" onClick={() => setText(undefined)}>Revert</Button>
        </div>
      </div>}
  </SectionCard>;
}

export function JsonSection({ configuration, presentation, readOnly, edit, draft, calendars, report }: SectionProps) {
  // A draft's calendars come from its bindings; they show here but are edited in Schedules.
  const assembled = draft ? assembleDraft(draft, calendars) ?? configuration : configuration;
  const bound = Boolean(draft?.bindings.length);
  return <>
    <JsonPane title="Configuration JSON" value={assembled} editable={!readOnly} report={report}
      hint={bound ? 'Calendars are chosen in Schedules; any calendars in this text are ignored.' : undefined}
      check={value => configurationProblem(value)}
      apply={value => {
        const { calendars: _calendars, ...rest } = value;
        edit(() => ({ configuration: asConfiguration(bound || 'calendars' in value ? rest : value) }));
      }} />
    <JsonPane title="Presentation JSON" value={presentation ?? {}} editable={!readOnly} report={report}
      check={() => undefined}
      apply={value => edit(c => ({ configuration: c, presentation: value as Presentation }))} />
  </>;
}
