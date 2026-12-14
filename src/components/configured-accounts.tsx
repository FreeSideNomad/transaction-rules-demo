import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import {
  AccountRevisionConflict, type AccountAction, type AccountApi, type AccountMode, type AccountOpening,
  type AccountPosting, type AccountView, type PublishedAccountType,
} from '../account-api';
import type { AccountDetailResource, PreviewResource } from '../account-rest';
import { Button } from './ui/button';

export const configuredAccountPath = (id: string) => '#/accounts/detail/' + id;
export const configuredOpeningPath = (revision: string) => '#/accounts/new/' + revision;

export function displayModelName(name: string) {
  const words = name.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replaceAll('_', ' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
}

function message(form: FormData, name: string) {
  return String(form.get(name) ?? '').trim();
}

function AccountAlert({ error }: { error: string }) {
  return error ? <p className="notice error" role="alert">{error}</p> : null;
}

function PositionSummary({ positions }: { positions: AccountView['positions'] }) {
  return <div className="metrics">{positions.map(position => <section key={position.name}>
    <span>{displayModelName(position.name)}</span><strong>{position.amount}</strong>
  </section>)}</div>;
}

function PagedRows<T>({ rows, columns, children }: {
  rows: T[];
  columns: ReactNode;
  children: (row: T, index: number) => ReactNode;
}) {
  const [page, setPage] = useState(0);
  const perPage = 20;
  const count = Math.ceil(rows.length / perPage);
  const shown = Math.max(0, Math.min(page, count - 1));
  const start = shown * perPage;
  return <>
    <div className="table-scroll"><table>
      <thead>{columns}</thead>
      <tbody>{rows.slice(start, start + perPage).map((row, index) => children(row, start + index))}</tbody>
    </table></div>
    {count > 1 && <div className="panel-footer">
      <span>Page {shown + 1} of {count}</span>
      <div className="actions">
        <Button variant="outline" size="sm" disabled={!shown} onClick={() => setPage(shown - 1)}>Previous</Button>
        <Button variant="outline" size="sm" disabled={shown + 1 >= count} onClick={() => setPage(shown + 1)}>Next</Button>
      </div>
    </div>}
  </>;
}

function PostingTable({ rows }: { rows: AccountPosting[] }) {
  if (!rows.length) return <p className="empty">No postings.</p>;
  return <PagedRows rows={rows} columns={<tr><th>Value date</th><th>Posting</th><th>Origin</th><th className="numeric">Amount</th></tr>}>
    {(row, index) => <tr key={index}>
      <td className="date-text">{row.valueDate}</td>
      <td>{displayModelName(row.type)}</td>
      <td>{row.adjustment ? 'Adjustment' : row.systemGenerated ? 'Engine' : 'External'}</td>
      <td className="numeric">{row.amount}</td>
    </tr>}
  </PagedRows>;
}

export function OpenConfiguredAccount({ revision, api }: { revision: string; api: AccountApi }) {
  const [product, setProduct] = useState<PublishedAccountType>();
  const [mode, setMode] = useState<AccountMode>();
  const [openingType, setOpeningType] = useState('');
  const [candidate, setCandidate] = useState<{ label: string; preview: PreviewResource }>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    void api.getType(revision).then(record => {
      if (!active) return;
      setProduct(record);
      setMode(record.descriptor.modes[0]);
    }).catch(failure => { if (active) setError(String(failure)); });
    return () => { active = false; };
  }, [api, revision]);

  async function review(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!product || !mode || busy) return;
    const form = new FormData(event.currentTarget);
    const label = message(form, 'label');
    if (!label) { setError('Enter an account name.'); return; }
    setBusy(true);
    setError('');
    setCandidate(undefined);
    try {
      const opening: AccountOpening = {
        mode,
        opened_on: message(form, 'opened'),
        properties: Object.fromEntries(product.descriptor.properties.map(name => [name, message(form, 'property:' + name)])),
        dates: Object.fromEntries(product.descriptor.dates.map(name => [name, message(form, 'date:' + name)]).filter(entry => entry[1])),
      };
      if (mode === 'live' && openingType) {
        opening.opening_posting = { transaction_type: openingType, amount: message(form, 'opening-amount') };
      }
      setCandidate({ label, preview: await api.previewOpening(revision, opening) });
    } catch (failure) {
      setError(String(failure));
    } finally {
      setBusy(false);
    }
  }

  async function open() {
    if (!candidate || busy) return;
    setBusy(true);
    setError('');
    try {
      const saved = await api.openAccount(candidate.label, candidate.preview.id);
      window.location.hash = configuredAccountPath(saved.id);
    } catch (failure) {
      setError(String(failure));
      setBusy(false);
    }
  }

  return <>
    <header className="page-title"><div><h1>Open account</h1>
      {product && <p>{displayModelName(product.descriptor.name)}</p>}</div></header>
    <AccountAlert error={error} />
    {product && <form className="panel panel-body account-operation-form" onSubmit={review}
      onInput={() => { setCandidate(undefined); setError(''); }}>
      <div className="field-grid">
        <label>Account name<input name="label" required disabled={busy} /></label>
        <label>Opening date<input name="opened" type="date" required disabled={busy} /></label>
        <label>Account mode<select value={mode} disabled={busy} onChange={event => setMode(event.target.value as AccountMode)}>
          {product.descriptor.modes.map(option => <option key={option} value={option}>{displayModelName(option)}</option>)}
        </select></label>
        {product.descriptor.properties.map(name => <label key={name}>{displayModelName(name)}
          <input name={'property:' + name} inputMode="decimal" disabled={busy} required />
        </label>)}
        {product.descriptor.dates.map(name => <label key={name}>{displayModelName(name)}
          <input name={'date:' + name} type="date" disabled={busy} />
        </label>)}
        {mode === 'live' && product.descriptor.transactionTypes.length > 0 && <label>Opening transaction
          <select value={openingType} onChange={event => setOpeningType(event.target.value)} disabled={busy}>
            <option value="">No opening transaction</option>
            {product.descriptor.transactionTypes.map(name => <option key={name} value={name}>{displayModelName(name)}</option>)}
          </select>
        </label>}
        {mode === 'live' && openingType && <label>Opening amount
          <input name="opening-amount" inputMode="decimal" required disabled={busy} />
        </label>}
      </div>
      <div className="actions"><Button type="submit" variant="outline" disabled={busy}>Review opening</Button></div>
    </form>}
    {candidate && <section className="panel">
      <div className="panel-head"><h2>Opening preview</h2></div>
      <div className="panel-body"><PositionSummary positions={candidate.preview.snapshot.positions} /></div>
      {candidate.preview.snapshot.mode === 'live' && <PostingTable rows={candidate.preview.snapshot.postings} />}
      <div className="panel-footer"><Button type="button" onClick={() => void open()} disabled={busy}>Open account</Button></div>
    </section>}
  </>;
}

type Editor = 'post' | 'advance' | 'forecast' | 'solve';
const actionLabels: Record<Editor, string> = {
  post: 'Post transaction',
  advance: 'Run day ends',
  forecast: 'Run forecast',
  solve: 'Solve instalments',
};

export function ConfiguredAccountDetail({ id, api }: { id: string; api: AccountApi }) {
  const [loaded, setLoaded] = useState<AccountDetailResource>();
  const [editor, setEditor] = useState<Editor>();
  const [previewResource, setPreview] = useState<PreviewResource>();
  const preview = previewResource?.snapshot;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    void api.getAccount(id).then(result => { if (active) setLoaded(result); })
      .catch(failure => { if (active) setError(String(failure)); });
    return () => { active = false; };
  }, [api, id]);

  function select(action: Editor) {
    setEditor(action);
    setPreview(undefined);
    setError('');
  }

  async function propose(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!loaded || !editor || busy) return;
    const form = new FormData(event.currentTarget);
    let action: AccountAction;
    switch (editor) {
      case 'post':
        action = { kind: 'post', transaction_type: message(form, 'type'), amount: message(form, 'amount'), value_date: message(form, 'date') };
        break;
      case 'solve':
        action = { kind: 'solve', from: message(form, 'date'), fixed: {}, adjust_final: form.has('adjust-final') };
        break;
      default:
        action = { kind: editor, to: message(form, 'date') };
        break;
    }
    setBusy(true);
    setError('');
    setPreview(undefined);
    try {
      setPreview(await api.previewAction(id, loaded.record.revision, action));
    } catch (failure) {
      await actionFailed(failure);
    } finally {
      setBusy(false);
    }
  }

  async function apply() {
    if (!loaded || !previewResource || busy || editor === 'forecast') return;
    setBusy(true);
    setError('');
    try {
      setLoaded({ ...loaded, record: await api.applyAction(id, loaded.record.revision, previewResource.id) });
      setPreview(undefined);
      setEditor(undefined);
    } catch (failure) {
      await actionFailed(failure);
    } finally {
      setBusy(false);
    }
  }

  async function actionFailed(failure: unknown) {
    setError(String(failure));
    if (failure instanceof AccountRevisionConflict) {
      setPreview(undefined);
      try { setLoaded(await api.getAccount(id)); } catch (reloadFailure) { setError(String(reloadFailure)); }
    }
  }

  if (!loaded) return error ? <AccountAlert error={error} /> : <p role="status">Loading account…</p>;
  const { product, record: { snapshot, label } } = loaded;
  const businessDate = snapshot.mode === 'live' ? snapshot.businessDate : undefined;
  const forecast = preview?.projection;
  const projectedRows = forecast && 'postings' in forecast ? forecast.postings :
    preview?.mode === 'live' && snapshot.mode === 'live' ? preview.postings.slice(snapshot.postings.length) : [];
  return <>
    <header className="page-title">
      <div><h1>{label}</h1><p>{displayModelName(product.descriptor.name)} · {businessDate ? 'Business date ' + businessDate : 'Forecast'}</p></div>
      <div className="actions">
        {snapshot.mode === 'live' ? <>
          {product.descriptor.transactionTypes.length > 0 && <Button variant="outline" onClick={() => select('post')} disabled={busy}>Post transaction</Button>}
          <Button variant="outline" onClick={() => select('advance')} disabled={busy}>Run day ends</Button>
        </> : <>
          <Button variant="outline" onClick={() => select('forecast')} disabled={busy}>Run forecast</Button>
          {product.descriptor.capabilities.instalments && <Button variant="outline" onClick={() => select('solve')} disabled={busy}>Solve instalments</Button>}
        </>}
      </div>
    </header>
    <AccountAlert error={error} />
    <PositionSummary positions={snapshot.positions} />
    {editor && <section className="panel">
      <div className="panel-head"><h2>{actionLabels[editor]}</h2></div>
      <form className="panel-body account-operation-form" key={editor} onSubmit={propose} onInput={() => setPreview(undefined)}>
        <div className="field-grid">
          {editor === 'post' && <>
            <label>Transaction type<select name="type" disabled={busy}>
              {product.descriptor.transactionTypes.map(type => <option key={type} value={type}>{displayModelName(type)}</option>)}
            </select></label>
            <label>Amount<input name="amount" inputMode="decimal" disabled={busy} required /></label>
          </>}
          <label>{editor === 'post' ? 'Value date' : editor === 'advance' ? 'Target business date' : editor === 'solve' ? 'Solve from' : 'Forecast through'}
            <input type="date" name="date" disabled={busy} required
              defaultValue={editor === 'post' ? businessDate : editor === 'solve' ? snapshot.openedOn : undefined}
              max={editor === 'post' ? businessDate : undefined} />
          </label>
          {editor === 'solve' && <label className="inline-checkbox"><input type="checkbox" name="adjust-final" defaultChecked disabled={busy} /> Adjust final instalment</label>}
        </div>
        <div className="actions"><Button type="submit" disabled={busy}>Preview</Button>
          <Button type="button" variant="outline" disabled={busy} onClick={() => { setEditor(undefined); setPreview(undefined); }}>Cancel</Button></div>
      </form>
    </section>}
    {preview && <section className="panel">
      <div className="panel-head"><h2>Preview</h2>
        {preview.mode === 'live' && <span className="date-text">{preview.businessDate}</span>}</div>
      <div className="panel-body">
        <PositionSummary positions={forecast && 'positions' in forecast ? forecast.positions : preview.positions} />
        {forecast && 'payment' in forecast && <p>Regular payment {forecast.payment} · Final payment {forecast.finalPayment} · Ending position {forecast.endingPosition}</p>}
      </div>
      {projectedRows.length > 0 && <PostingTable rows={projectedRows} />}
      {editor !== 'forecast' && <div className="panel-footer"><Button onClick={() => void apply()} disabled={busy}>Apply preview</Button></div>}
    </section>}
    {snapshot.mode === 'live' ? <section className="panel">
      <div className="panel-head"><h2>Posting history</h2></div>
      <PostingTable rows={snapshot.postings} />
    </section> : snapshot.instalments.length > 0 && <section className="panel">
      <div className="panel-head"><h2>Instalment schedule</h2></div>
      <PagedRows rows={snapshot.instalments} columns={<tr><th>Due date</th><th className="numeric">Amount</th></tr>}>
        {row => <tr key={row.date}><td className="date-text">{row.date}</td><td className="numeric">{row.amount}</td></tr>}
      </PagedRows>
    </section>}
  </>;
}
