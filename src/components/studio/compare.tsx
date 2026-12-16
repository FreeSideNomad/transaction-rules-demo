import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import {
  AccountHttpError, type AccountApi, type AccountTypeDisplay, type Comparison, type ComparisonTarget,
  type OpeningForm as OpeningFormValues,
} from '../../account-api';
import { formatMoney } from '../../lib/account-money';
import { groupChanges, type ChangeGroup } from '../../lib/change-groups';
import { compactJson, measureLabel, negateAmount } from '../../lib/comparison';
import { asConfiguration, type Configuration } from '../../lib/configuration-doc';
import { formatPositionAmount } from '../../lib/position-amount';
import { prune } from '../../lib/presentation-doc';
import { positionLabel } from '../../lib/presentation';
import { assembleDraft } from '../../lib/studio-assemble';
import type { Draft } from '../../lib/studio-drafts';
import { Button } from '../ui/button';
import { OpeningForm } from '../opening-form';
import { Notice } from '../page-chrome';
import { PositionSummary, PostingTable } from '../posting-table';
import { draftStore } from './drafts-context';
import { useCalendarRevisions } from './hooks/use-calendar-revisions';
import { studioPaths } from './studio-routes';
import { settled, useDriver } from './tour-drivers';

/** One side of a comparison: a published revision, or a draft held in this browser. */
export type CompareSource = { revision: string } | { draft: string };

const SHOWN_POSTINGS = 10;
const UNAVAILABLE = 'That revision is unavailable.';

interface SideState {
  /** What `compareTypes` takes for this side; absent while it loads. */
  target?: ComparisonTarget; configuration?: Configuration; display?: AccountTypeDisplay;
  label: string; lineage?: string; error?: string;
  /** Why the draft could not be described; the comparison still runs, but its screen cannot be drawn. */
  describeError?: string;
  /** Tries a failed load again. */
  retry?: () => void;
}

/** Loads a side's configuration and display. A draft is assembled with its calendars, as publishing does. */
function useSide(api: AccountApi, source: CompareSource): SideState {
  // Read in an effect, not while rendering: the workspace being left saves its last edit when it unmounts, which is after this render
  // but before this effect runs (React runs a commit's cleanups before its effects). The draft bar's Compare link also flushes first.
  const [stored, setStored] = useState<{ draft: Draft | undefined }>();
  const draftId = 'draft' in source ? source.draft : undefined;
  useEffect(() => { setStored(draftId ? { draft: draftStore.get(draftId) } : undefined); }, [draftId]);
  const draft = stored?.draft;
  const { revisions, failed, retry } = useCalendarRevisions(api, draft?.bindings.map(binding => binding.revision).filter(Boolean) ?? []);
  const assembled = useMemo(() => draft && assembleDraft(draft, revisions), [draft, revisions]);
  const [state, setState] = useState<SideState>({ label: 'revision' in source ? 'Revision' : 'Draft' });
  const key = 'revision' in source ? source.revision : 'draft:' + source.draft;
  useEffect(() => {
    let active = true;
    if ('revision' in source) {
      setState({ label: 'Revision' });
      api.getType(source.revision).then(found => {
        if (active) setState({ target: found.product_revision, configuration: asConfiguration(found.configuration), display: found.display,
          label: 'Revision ' + found.number, lineage: found.lineage });
      }, failure => {
        if (active) setState({ label: 'Revision', error: failure instanceof AccountHttpError && failure.status === 404 ? UNAVAILABLE : String(failure) });
      });
    } else {
      if (!stored) return;
      if (!draft) { setState({ label: 'Draft', error: 'This draft is not in this browser.' }); return; }
      if (!assembled) {
        setState({ label: 'Draft', lineage: draft.configuration.name,
          ...failed.length && { error: "The draft's calendars could not be loaded.", retry } });
        return;
      }
      const presentation = draft.presentation && prune(draft.presentation);
      setState({ label: 'Draft', lineage: draft.configuration.name, configuration: assembled,
        target: { draft: { configuration: assembled, ...(presentation && { presentation }) } } });
      api.describeType(assembled, presentation).then(({ display }) => {
        if (active) setState(previous => ({ ...previous, display }));
      }, failure => {
        if (active) setState(previous => ({ ...previous, describeError: failure instanceof Error ? failure.message : String(failure) }));
      });
    }
    return () => { active = false; };
  }, [api, key, stored, draft, assembled, failed.length, retry]);
  return state;
}

export interface ComparisonRun {
  through: string; setThrough: (date: string) => void; busy: boolean;
  fieldErrors: Record<string, string>; runError: string; result?: Comparison;
  /** Runs both sides on the same inputs. */
  run: (form: OpeningFormValues) => Promise<void>;
  /** Forgets the last result and its errors, as when the inputs change. */
  clear: () => void;
}

/** The form state and the run action of a comparison, in one place. A stale answer is dropped. */
export function useComparisonRun(api: AccountApi, left: ComparisonTarget | undefined, right: ComparisonTarget | undefined): ComparisonRun {
  const [through, setThrough] = useState('');
  const [busy, setBusy] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [runError, setRunError] = useState('');
  const [result, setResult] = useState<Comparison>();
  const sequence = useRef(0);
  const clear = () => { sequence.current += 1; setBusy(false); setResult(undefined); setRunError(''); setFieldErrors({}); };
  async function run(form: OpeningFormValues) {
    if (busy) return;
    clear();
    if (!left || !right) { setRunError('The comparison cannot be run: one side could not be loaded.'); return; }
    const mine = sequence.current;
    setBusy(true);
    try {
      const compared = await api.compareTypes(left, right, form, through || undefined);
      if (mine === sequence.current) setResult(compared);
    } catch (failure) {
      if (mine !== sequence.current) return;
      if (failure instanceof AccountHttpError && failure.status === 404) setRunError(UNAVAILABLE);
      else if (failure instanceof AccountHttpError && failure.diagnostics.length) {
        const byPath: Record<string, string> = {};
        for (const { path, message } of failure.diagnostics) byPath[path] = byPath[path] ? byPath[path] + ' ' + message : message;
        setFieldErrors(byPath);
      } else setRunError(String(failure));
    } finally {
      if (mine === sequence.current) setBusy(false);
    }
  }
  return { through, setThrough, busy, fieldErrors, runError, result, run, clear };
}

function ChangedRates({ group, left, right }: { group: ChangeGroup; left: string; right: string }) {
  return <>{group.rates?.map(table => <div key={table.table + table.date} className="table-scroll">
    <table className="studio-table" aria-label={`${table.table} from ${table.date}`}>
      <caption>{table.table} · from {table.date} · % a year</caption>
      <thead><tr><th scope="col">Tier</th><th scope="col" className="numeric">{left}</th><th scope="col" className="numeric">{right}</th></tr></thead>
      <tbody>{table.rows.map((row, index) => <tr key={index}>
        <th scope="row">{row.tier}</th>
        <td className="numeric studio-changed">{row.left ?? '—'}</td>
        <td className="numeric studio-changed">{row.right ?? '—'}</td>
      </tr>)}</tbody>
    </table>
  </div>)}</>;
}

function WhatChanged({ groups, left, right, ran }: { groups: ChangeGroup[]; left: string; right: string; ran: boolean }) {
  return <section className="studio-card" aria-label="What changed" data-tour="compare:diff">
    <header><div><h2>What changed</h2><p>Grouped by the section that holds each setting.</p></div></header>
    {!ran ? <p className="studio-empty">Run both sides to see what changed.</p>
      : groups.length === 0 ? <p className="studio-empty">No configuration changes.</p>
        : <div className="studio-changes">{groups.map(group => <section key={group.section} aria-label={group.title}>
          <h3>{group.title}</h3>
          <ChangedRates group={group} left={left} right={right} />
          {group.items.length > 0 && <div className="table-scroll"><table className="studio-table" aria-label={group.title + ' changes'}>
            <thead><tr><th scope="col">Setting</th><th scope="col">{left}</th><th scope="col">{right}</th></tr></thead>
            <tbody>{group.items.map(item => <tr key={item.path}>
              <th scope="row">{item.label}<br /><code className="studio-muted">{item.path}</code></th>
              <td className="studio-changed"><code>{compactJson(item.left)}</code></td>
              <td className="studio-changed"><code>{compactJson(item.right)}</code></td>
            </tr>)}</tbody>
          </table></div>}
        </section>)}</div>}
  </section>;
}

function SideCard({ which, side, state, other, result, bothLive }: {
  which: 'left' | 'right'; side?: Comparison['left']; state: SideState; other: string; result?: Comparison; bothLive: boolean;
}) {
  const display = state.display;
  const snapshot = side?.snapshot;
  const currency = snapshot?.currency ?? 'USD';
  const fullPrecision = (name: string) => !!snapshot?.positions.some(item => item.name === name && item.fullPrecision);
  const differences = display && result ? result.outcomes.flatMap(row => {
    if (row.difference === null || !/[1-9]/.test(row.difference)) return [];
    // The server's difference is right minus left.
    const own = which === 'right' ? row.difference : negateAmount(row.difference);
    const text = row.kind === 'position' ? formatPositionAmount(display, row.name, own, currency, fullPrecision(row.name), true) : formatMoney(own, currency, { signed: true });
    return [{ key: row.kind + ':' + row.name, label: measureLabel(row.kind, row.name, name => positionLabel(display, name), bothLive),
      text: text + ' ' + (own.startsWith('-') ? 'less' : 'more') + ' than ' + other }];
  }) : [];
  // The payments this side's account has, whether or not the other side differs, or has them at all.
  const payments = result ? result.outcomes.flatMap(row => {
    const own = row[which];
    return row.kind === 'position' || own === null ? [] : [{ key: row.kind, label: measureLabel(row.kind, row.name, name => name, snapshot?.mode === 'live'), text: formatMoney(own, currency) }];
  }) : [];
  return <section className="studio-card" aria-label={state.label} data-tour={`compare:side:${which}`}>
    <header><div><h2>{state.label}</h2><p>{state.lineage ?? ''}</p></div></header>
    <div className="studio-compare-side">
      {state.error && <p className="notice error" role="alert">{state.error}{state.retry && <> <Button type="button" variant="outline" size="sm" onClick={state.retry}>Retry</Button></>}</p>}
      {state.describeError && <p className="notice error" role="alert">The draft's screen could not be described: {state.describeError}</p>}
      {!side && !state.error && <p className="studio-empty">{result ? 'No outcome for this side.' : 'Run both sides to see the outcome.'}</p>}
      {side?.error && <div className="notice error" role="alert">
        <p>{state.label} could not open: {side.error.detail}</p>
        {side.error.diagnostics?.map((item, index) => <p key={index + item.path + item.code}><code>{item.path}</code> {item.message}</p>)}
      </div>}
      {snapshot && display && <>
        <PositionSummary positions={snapshot.positions} currency={snapshot.currency} display={display} />
        {payments.length > 0 && <ul className="studio-payments" aria-label="Payments">
          {payments.map(item => <li key={item.key}><strong>{item.label}</strong> <span className="money">{item.text}</span></li>)}
        </ul>}
        {differences.length > 0 && <ul className="studio-differences" aria-label="Differences">
          {differences.map(item => <li key={item.key}><strong>{item.label}</strong> {item.text}</li>)}
        </ul>}
        {snapshot.mode === 'live'
          ? <>
            <PostingTable rows={snapshot.postings.slice(0, SHOWN_POSTINGS)} allRows={snapshot.postings} display={display} currency={snapshot.currency}
              traces={snapshot.positions.filter(position => display.ledger.columns.includes('running:' + position.name))} />
            {snapshot.postings.length > SHOWN_POSTINGS && <p className="studio-muted">Showing the first {SHOWN_POSTINGS} of {snapshot.postings.length} postings.</p>}
          </>
          : <p className="studio-muted">A forecast has no postings, only its projected positions.</p>}
      </>}
    </div>
  </section>;
}

function RevisionSelect({ id, label, value, options, onChange }: {
  id: string; label: string; value: string; options: { id: string; number: number }[]; onChange: (revision: string) => void;
}) {
  return <label className="studio-compare" htmlFor={id}>
    <span className="studio-field-label">{label}</span>
    <select id={id} value={value} onChange={event => onChange(event.target.value)}>
      {!options.some(item => item.id === value) && <option value={value}>Unknown revision</option>}
      {options.map(item => <option key={item.id} value={item.id}>Revision {item.number}</option>)}
    </select>
  </label>;
}

/** Compares two sides on the same opening inputs: what changed, grouped by section, and both outcomes. */
export function Compare({ api, left, right }: { api: AccountApi; left: CompareSource; right: CompareSource }) {
  const leftSide = useSide(api, left);
  const rightSide = useSide(api, right);
  const comparison = useComparisonRun(api, leftSide.target, rightSide.target);
  const { result } = comparison;
  // Runs both sides as Run both does, on the values it is given, and resolves once the result or the failure is on screen.
  // The values the tour ran with: the form is drawn again from them, so the screen shows what was run.
  const [driven, setDriven] = useState<OpeningFormValues>();
  const current = useRef({ comparison, leftSide, rightSide });
  current.current = { comparison, leftSide, rightSide };
  useDriver('compare', async (form, through) => {
    const failed = () => current.current.leftSide.error ?? current.current.rightSide.error;
    try { await settled(() => !!(current.current.leftSide.target && current.current.rightSide.target) || !!failed()); }
    catch { throw new Error('compare: the two sides did not load.'); }
    if (failed()) throw new Error('compare: ' + failed());
    if (through !== undefined) {
      current.current.comparison.setThrough(through);
      await settled(() => current.current.comparison.through === through);
    }
    setDriven(form);
    await new Promise<void>(resolve => setTimeout(resolve, 0));
    await current.current.comparison.run(form);
    await settled(() => { const run = current.current.comparison; return !!run.result || !!run.runError || Object.keys(run.fieldErrors).length > 0; });
    const { result: found, runError, fieldErrors } = current.current.comparison;
    if (!found) throw new Error('compare: ' + (runError || Object.values(fieldErrors).join(' ')));
  });
  const [history, setHistory] = useState<{ id: string; number: number }[]>([]);
  const lineage = leftSide.lineage ?? rightSide.lineage;
  useEffect(() => {
    if (!lineage) return;
    let active = true;
    api.listTypes(lineage).then(list => {
      if (active) setHistory(list.map(item => ({ id: item.product_revision, number: item.number })).sort((a, b) => a.number - b.number));
    }, () => undefined);
    return () => { active = false; };
  }, [api, lineage]);

  const groups = useMemo(() => result && leftSide.configuration && rightSide.configuration
    ? groupChanges(result.changes, leftSide.configuration, rightSide.configuration) : [], [result, leftSide.configuration, rightSide.configuration]);
  // One side failing leaves the other, the inputs and the changes in place; the form comes from whichever side loaded.
  const display = leftSide.display ?? rightSide.display;
  const live = [leftSide.display, rightSide.display].some(item => item?.opening.modes.includes('live'));
  const bothLive = result?.left.snapshot?.mode === 'live' && result.right.snapshot?.mode === 'live';
  const go = (nextLeft: string, nextRight: string) => {
    window.location.hash = 'draft' in right ? studioPaths.draftCompare(right.draft, nextLeft) : studioPaths.compare(nextLeft, nextRight);
  };
  const back = 'draft' in right ? studioPaths.draft(right.draft) : 'revision' in right ? studioPaths.revision(right.revision) : studioPaths.catalog;

  return <div className="studio-workspace">
    <header className="studio-header">
      <nav className="studio-crumbs" aria-label="Account type path">
        <a href={studioPaths.catalog}>Account types</a><ChevronRight size={14} aria-hidden="true" /><span>Compare</span>
      </nav>
      <div className="studio-title"><h1>{'draft' in right ? 'Compare draft' : 'Compare revisions'}</h1></div>
      {lineage && <p className="mono studio-lineage">{lineage}</p>}
      <div className="actions">
        {'revision' in left && <RevisionSelect id="compare-left" label="Left" value={left.revision} options={history} onChange={revision => go(revision, 'revision' in right ? right.revision : '')} />}
        {'revision' in right && <RevisionSelect id="compare-right" label="Right" value={right.revision} options={history} onChange={revision => go('revision' in left ? left.revision : '', revision)} />}
        <a href={back}>Back</a>
      </div>
    </header>
    <Notice text={comparison.runError} error />
    {display && <section className="studio-card" aria-label="Inputs" data-tour="compare:form">
      <header><div><h2>Inputs</h2><p>Both sides open with these values.</p></div></header>
      <OpeningForm key={JSON.stringify(driven ?? null)} initial={driven} display={display} busy={comparison.busy} errors={comparison.fieldErrors} onEdit={comparison.clear}
        nameless submitLabel="Run both" submitTour="compare:run" onSubmit={(_label, form) => void comparison.run(form)}>
        {live && <div className="field">
          <label htmlFor="compare-through">Run through</label>
          <input id="compare-through" data-tour="compare:through" type="date" value={comparison.through} disabled={comparison.busy}
            aria-invalid={comparison.fieldErrors['/through'] ? true : undefined}
            onChange={event => { comparison.clear(); comparison.setThrough(event.target.value); }} />
          {comparison.fieldErrors['/through'] && <small className="field-error" role="alert">{comparison.fieldErrors['/through']}</small>}
        </div>}
      </OpeningForm>
    </section>}
    <>
      <WhatChanged groups={groups} left={leftSide.label} right={rightSide.label} ran={!!result} />
      <div className="studio-split">
        <SideCard which="left" side={result?.left} state={leftSide} other={rightSide.label} result={result} bothLive={!!bothLive} />
        <SideCard which="right" side={result?.right} state={rightSide} other={leftSide.label} result={result} bothLive={!!bothLive} />
      </div>
    </>
  </div>;
}

/** `#/studio/drafts/<id>/compare`: the draft on the right, against its base revision unless another is chosen. */
export function DraftCompare({ api, draft, against }: { api: AccountApi; draft: string; against?: string }) {
  const stored = draftStore.get(draft);
  const base = against ?? stored?.base_revision;
  if (!stored) return <section className="studio-missing"><h1>This draft is not in this browser</h1>
    <p>Drafts are kept in the browser that made them.</p><a href={studioPaths.catalog}>Back to Account types</a></section>;
  if (!base) return <section className="studio-missing"><h1>Nothing to compare with</h1>
    <p>This draft has not started from a published revision.</p><a href={studioPaths.draft(draft)}>Back to the draft</a></section>;
  return <Compare api={api} left={{ revision: base }} right={{ draft }} key={draft + base} />;
}
