import { useEffect, useRef, useState } from 'react';
import {
  AccountHttpError, type AccountApi, type Comparison, type OpeningForm as OpeningFormValues, type PublishedAccountType,
} from '../../account-api';
import { formatMoney } from '../../lib/account-money';
import { compactJson, measureLabel, signedDifference } from '../../lib/comparison';
import { formatPositionAmount } from '../../lib/position-amount';
import { positionLabel } from '../../lib/presentation';
import { configuredOpeningPath } from '../configured-accounts';
import { OpeningForm } from '../opening-form';
import { Notice, PageTitle } from '../page-chrome';
import { studioComparePath, studioRevisionPath } from './studio-paths';

type Side = Comparison['left'];

export function RevisionComparison({ left, right, api }: { left: string; right: string; api: AccountApi }) {
  const [leftType, setLeftType] = useState<PublishedAccountType>();
  const [history, setHistory] = useState<PublishedAccountType[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [through, setThrough] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [runError, setRunError] = useState('');
  const [result, setResult] = useState<Comparison>();
  const sequence = useRef(0);

  useEffect(() => {
    let active = true;
    void (async () => {
      const found = await api.getType(left);
      const lineage = await api.listTypes(found.lineage);
      if (!active) return;
      setLeftType(found);
      setHistory([...lineage].sort((a, b) => a.number - b.number));
    })().catch(failure => {
      if (!active) return;
      setError(failure instanceof AccountHttpError && failure.status === 404 ? 'That revision is unavailable.' : String(failure));
    });
    return () => { active = false; };
  }, [api, left]);

  function clear() {
    sequence.current += 1;
    setBusy(false);
    setResult(undefined);
    setRunError('');
    setFieldErrors({});
  }

  async function run(form: OpeningFormValues) {
    if (busy) return;
    clear();
    const mine = sequence.current;
    setBusy(true);
    try {
      const compared = await api.compareTypes(left, right, form, through || undefined);
      if (mine === sequence.current) setResult(compared);
    } catch (failure) {
      if (mine !== sequence.current) return;
      if (failure instanceof AccountHttpError && failure.status === 404) setRunError('That revision is unavailable.');
      else if (failure instanceof AccountHttpError && failure.diagnostics.length) {
        const byPath: Record<string, string> = {};
        for (const { path, message } of failure.diagnostics) byPath[path] = byPath[path] ? byPath[path] + ' ' + message : message;
        setFieldErrors(byPath);
      } else setRunError(String(failure));
    } finally {
      if (mine === sequence.current) setBusy(false);
    }
  }

  if (!leftType) return <>
    <PageTitle title="Compare revisions" />
    <Notice text={error} error />
    {!error && <p role="status">Loading revisions…</p>}
  </>;

  const display = leftType.display;
  const live = display.opening.modes.includes('live');
  const choose = (nextLeft: string, nextRight: string) => { window.location.hash = studioComparePath(nextLeft, nextRight); };
  const known = (id: string) => history.some(item => item.product_revision === id);
  const options = (selected: string) => <>
    {!known(selected) && <option value={selected}>Unknown revision</option>}
    {history.map(item => <option key={item.product_revision} value={item.product_revision}>revision {item.number}</option>)}
  </>;
  return <>
    <PageTitle title="Compare revisions" description={'Lineage ' + leftType.lineage + ' · ' + display.account_type.label}>
      <a className="back-link" href={studioRevisionPath(right)}>Back to revision</a>
    </PageTitle>
    <section className="panel panel-body">
      <div className="field-grid">
        <div className="field">
          <label htmlFor="compare-left">Left revision</label>
          <select id="compare-left" value={left} onChange={event => choose(event.target.value, right)}>
            {options(left)}
          </select>
        </div>
        <div className="field">
          <label htmlFor="compare-right">Right revision</label>
          <select id="compare-right" value={right} onChange={event => choose(left, event.target.value)}>
            {options(right)}
          </select>
        </div>
      </div>
    </section>
    <Notice text={runError || (known(left) && known(right) ? '' : 'That revision is unavailable.')} error />
    <OpeningForm display={display} busy={busy} errors={fieldErrors} onEdit={clear} nameless submitLabel="Run comparison"
      onSubmit={(_label, form) => void run(form)}>
      {live && <div className="field">
        <label htmlFor="compare-through">Run through</label>
        <input id="compare-through" type="date" value={through} disabled={busy}
          aria-invalid={fieldErrors['/through'] ? true : undefined}
          aria-describedby={fieldErrors['/through'] ? 'compare-through-error' : undefined}
          onChange={event => setThrough(event.target.value)} />
        {fieldErrors['/through'] && <small id="compare-through-error" className="field-error" role="alert">{fieldErrors['/through']}</small>}
      </div>}
    </OpeningForm>
    {result && <Results result={result} display={display} />}
  </>;
}

function Results({ result, display }: { result: Comparison; display: PublishedAccountType['display'] }) {
  const { left, right } = result;
  const snapshot = left.snapshot ?? right.snapshot;
  const currency = snapshot?.currency;
  const bothLive = left.snapshot?.mode === 'live' && right.snapshot?.mode === 'live';
  const fullPrecision = (name: string) =>
    [left.snapshot, right.snapshot].some(side => side?.positions.some(item => item.name === name && item.fullPrecision));
  const money = (amount: string | null, name: string, kind: string, signed = false) => amount === null ? '—'
    : kind === 'position' ? formatPositionAmount(display, name, amount, currency ?? 'USD', fullPrecision(name), signed)
      : formatMoney(amount, currency, { signed });
  return <>
    <section className="panel" aria-labelledby="comparison-outcome">
      <div className="panel-head"><h2 id="comparison-outcome">Outcome</h2></div>
      {(left.error || right.error) && <div className="panel-body">
        {[left, right].filter(side => side.error).map(side => <div key={side.product_revision} className="notice error" role="alert">
          <p>Revision {side.number} could not open: {side.error?.detail}</p>
          {side.error?.diagnostics?.map((item, index) => <p key={index + item.path + item.code}><code>{item.path}</code> {item.message}</p>)}
        </div>)}
      </div>}
      {result.outcomes.length > 0 && <div className="table-scroll"><table aria-label="Outcome">
        <thead><tr><th scope="col">Measure</th><th scope="col" className="numeric">revision {left.number}</th>
          <th scope="col" className="numeric">revision {right.number}</th><th scope="col" className="numeric">Difference</th></tr></thead>
        <tbody>{result.outcomes.map(row => <tr key={row.kind + ':' + row.name}>
          <th scope="row">{measureLabel(row.kind, row.name, name => positionLabel(display, name), bothLive)}</th>
          <td className="numeric">{money(row.left, row.name, row.kind)}</td>
          <td className="numeric">{money(row.right, row.name, row.kind)}</td>
          <td className="numeric">{signedDifference(row.difference, (amount, signed) => money(amount, row.name, row.kind, signed))}</td>
        </tr>)}</tbody>
      </table></div>}
      <div className="panel-body actions"><SideLink side={left} /><SideLink side={right} /></div>
    </section>
    <section className="panel" aria-labelledby="comparison-changes">
      <div className="panel-head"><h2 id="comparison-changes">Configuration changes</h2></div>
      {result.changes.length ? <div className="table-scroll"><table aria-label="Configuration changes">
        <thead><tr><th scope="col">Path</th><th scope="col">revision {left.number}</th><th scope="col">revision {right.number}</th></tr></thead>
        <tbody>{result.changes.map(change => <tr key={change.path}>
          <td><code>{change.path}</code></td>
          <td><code>{compactJson(change.left)}</code></td>
          <td><code>{compactJson(change.right)}</code></td>
        </tr>)}</tbody>
      </table></div> : <p className="empty">No configuration changes.</p>}
    </section>
  </>;
}

function SideLink({ side }: { side: Side }) {
  return <a href={configuredOpeningPath(side.product_revision ?? '')}>Open account on revision {side.number}</a>;
}
