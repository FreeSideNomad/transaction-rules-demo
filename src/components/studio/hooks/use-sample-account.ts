import { useEffect, useMemo, useRef, useState } from 'react';
import type { AccountApi, AccountTypeDisplay, Comparison, ComparisonTarget, OpeningForm } from '../../../account-api';
import { onTestReset } from '../../../lib/test-reset';
import { prune, same, type Presentation } from '../../../lib/presentation-doc';

let sampleDelay = 800;
/** Tests open the sample account at once instead of 800 ms after the last change; `onTestReset` puts it back. */
export const setSampleDelay = (ms: number) => { sampleDelay = ms; };
onTestReset(() => { sampleDelay = 800; });

export type SampleSnapshot = NonNullable<Comparison['left']['snapshot']>;
export interface SampleAccount { snapshot?: SampleSnapshot; error?: string; running: boolean }

/** The local calendar date as YYYY-MM-DD. */
export function localToday(now = new Date()): string {
  return [now.getFullYear(), now.getMonth() + 1, now.getDate()].map(part => String(part).padStart(2, '0')).join('-');
}

/**
 * An opening form the engine will take for any type: each field of the first offered mode gets its default,
 * else its minimum, else a plain number (a round sum for money). Choices take their first option.
 */
export function sampleForm(display: AccountTypeDisplay, today = localToday()): OpeningForm {
  const { opening } = display;
  const mode = opening.modes[0];
  const values: Record<string, string> = {};
  for (const field of opening.fields) {
    if (field.modes.length && mode && !field.modes.includes(mode)) continue;
    if (field.fixed !== undefined) { values[field.id] = field.fixed; continue; }
    if (!field.required && field.default === undefined) continue;
    values[field.id] = field.default ?? field.min
      ?? (field.type === 'choice' ? field.options?.[0]?.value : field.type === 'date' ? today : field.unit === 'currency' ? '1000' : '1') ?? '';
  }
  return { ...(mode && { mode }), opened_on: today, currency: opening.currency_fixed ?? opening.currency_default, values };
}

/** What the sample account is opened from: a draft's documents, or a published revision. */
export type SampleSource = { configuration: Record<string, unknown>; presentation: Presentation | undefined } | { revision: string };

/**
 * Opens a sample account from the draft (or a revision) as a dry run: `compareTypes` runs the engine in memory and
 * saves nothing, so the workspace's accounts are untouched. It runs 800 ms after the last change and drops stale answers.
 */
export function useSampleAccount(api: AccountApi, source: SampleSource | undefined, display: AccountTypeDisplay | undefined): SampleAccount {
  const form = useMemo(() => display && sampleForm(display), [display]);
  const [stable, setStable] = useState<{ source: SampleSource | undefined; form: OpeningForm | undefined }>({ source, form });
  useEffect(() => {
    setStable(previous => same(previous, { source, form }) ? previous : { source, form });
  }, [source, form]);

  const [result, setResult] = useState<Omit<SampleAccount, 'running'>>({});
  const [running, setRunning] = useState(false);
  const request = useRef(0);
  useEffect(() => {
    const id = ++request.current;
    const { source: current, form: opened } = stable;
    if (!current || !opened) { setRunning(false); setResult({}); return; }
    setRunning(true);
    const side: ComparisonTarget = 'revision' in current ? current.revision
      : { draft: { configuration: current.configuration, ...(current.presentation && { presentation: prune(current.presentation) }) } };
    const timer = setTimeout(() => {
      api.compareTypes(side, side, opened).then(compared => {
        if (id !== request.current) return;
        const left = compared.left;
        setResult(left.snapshot ? { snapshot: left.snapshot } : { error: left.error?.detail ?? 'The engine could not open a sample account.' });
        setRunning(false);
      }, failure => {
        if (id !== request.current) return;
        setResult({ error: failure instanceof Error ? failure.message : String(failure) });
        setRunning(false);
      });
    }, sampleDelay);
    return () => { clearTimeout(timer); request.current += 1; };
  }, [api, stable]);
  return { ...result, running };
}
