import { AccountOverrideForm } from './account-override-form';
import { EffectiveTerms } from './effective-terms';
import { DropdownMenu } from 'radix-ui';
import { Check, ChevronDown } from 'lucide-react';
import { accountCurrencies, formatAccountAmount, normalizeDecimal } from '../lib/account-money';
import { displayModelName } from '../lib/model-name';
import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import {
  AccountRevisionConflict, type AccountAction, type AccountApi, type AccountDetailResource, type AccountMode, type AccountOpening,
  type AccountOperation, type AccountPosting, type AccountTerms, type AccountView, type PreviewResource, type PublishedAccountType,
} from '../account-api';
import { Button } from './ui/button';

export const configuredAccountPath = (id: string) => '#/accounts/detail/' + id;
export const configuredOpeningPath = (revision: string) => '#/accounts/new/' + revision;

export { displayModelName };

function message(form: FormData, name: string) {
  return String(form.get(name) ?? '').trim();
}

function AccountAlert({ error }: { error: string }) {
  return error ? <p className="notice error" role="alert">{error}</p> : null;
}

function PositionSummary({ positions, currency }: { positions: AccountView['positions']; currency: string }) {
  return <div className="metrics">{positions.map(position => <section key={position.name}>
    <span>{displayModelName(position.name)}</span><strong>{formatAccountAmount(position.amount, currency, position.fullPrecision)}</strong>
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

function PostingTable({ rows, operations = [], traces = [], currency }: {
  rows: AccountPosting[]; operations?: AccountOperation[]; traces?: AccountView['positions']; currency: string;
}) {
  if (!rows.length) return <p className="empty">No postings.</p>;
  const adjustments = Object.assign({}, ...operations.map(operation => operation.adjustments)) as AccountOperation['adjustments'];
  const sorted = rows.toSorted((a, b) => (a.actionDate ?? '').localeCompare(b.actionDate ?? '') || a.valueDate.localeCompare(b.valueDate));
  return <PagedRows rows={sorted} columns={<tr><th>Value date</th><th>Action date</th><th>Posting</th><th>Origin</th><th className="numeric">Amount ({currency})</th>{traces.map(position => <th key={position.name} className="numeric">Running {displayModelName(position.name)}</th>)}</tr>}>
    {(row, index) => <tr key={index}>
      <td className="date-text">{row.valueDate}</td>
      <td className="date-text">{row.actionDate ?? '—'}</td>
      <td>{displayModelName(row.type)}{row.adjustment && (adjustments[row.sequence] ?? row.legacyAdjustment) && <details>
        <summary>Adjustment details</summary>
        Previously {(adjustments[row.sequence] ?? row.legacyAdjustment)?.previousAmount} · Recalculated {(adjustments[row.sequence] ?? row.legacyAdjustment)?.recalculatedAmount}
      </details>}</td>
      <td>{row.adjustment ? 'Adjustment' : row.systemGenerated ? 'Engine' : 'External'}</td>
      <td className="numeric">{formatAccountAmount(row.amount, currency, row.fullPrecision)}</td>
      {traces.map(position => {
        const amount = row.positions?.[position.name];
        return <td key={position.name} className="numeric">{amount === undefined ? '—' : formatAccountAmount(amount, currency, position.fullPrecision)}</td>;
      })}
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
        currency: message(form, 'currency'),
        properties: Object.fromEntries(product.descriptor.properties.map(name => [name, message(form, 'property:' + name)])),
        dates: Object.fromEntries(product.descriptor.dates.map(name => [name, message(form, 'date:' + name)]).filter(entry => entry[1])),
      };
      const calendars = form.getAll('calendar').map(String);
      if (calendars.length) opening.calendars = calendars;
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
        <label>Currency<select name="currency" defaultValue="USD" disabled={busy}>
          {accountCurrencies.map(code => <option key={code}>{code}</option>)}
        </select></label>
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
      {product.descriptor.calendars.length > 0 && <fieldset className="actions" disabled={busy}>
        <legend>Account calendars (optional)</legend>
        {product.descriptor.calendars.map(name => <label key={name} className="inline-checkbox">
          <input type="checkbox" name="calendar" value={name} /> {displayModelName(name)}
        </label>)}
      </fieldset>}
      <div className="actions"><Button type="submit" variant="outline" disabled={busy}>Review opening</Button></div>
    </form>}
    {candidate && <section className="panel">
      <div className="panel-head"><h2>Opening preview</h2></div>
      <div className="panel-body"><PositionSummary positions={candidate.preview.snapshot.positions} currency={candidate.preview.snapshot.currency} /></div>
      {candidate.preview.snapshot.mode === 'live' && <PostingTable rows={candidate.preview.snapshot.postings} currency={candidate.preview.snapshot.currency} />}
      <div className="panel-footer"><Button type="button" onClick={() => void open()} disabled={busy}>Open account</Button></div>
    </section>}
  </>;
}

type Editor = 'post' | 'advance' | 'forecast' | 'solve' | 'property' | 'override';
const actionLabels: Record<Editor, string> = {
  post: 'Post transaction',
  advance: 'Run day ends',
  forecast: 'Run forecast',
  solve: 'Solve instalments',
  property: 'Set dated property',
  override: 'Account override',
};

export function ConfiguredAccountDetail({ id, api, section }: { id: string; api: AccountApi; section?: 'terms' }) {
  const [loaded, setLoaded] = useState<AccountDetailResource>();
  const [editor, setEditor] = useState<Editor>();
  const [previewResource, setPreview] = useState<PreviewResource>();
  const preview = previewResource?.snapshot;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const [appliedOverride, setAppliedOverride] = useState<{ previous: AccountDetailResource['record']['snapshot']; period: string }>();
  const [overridePeriod, setOverridePeriod] = useState('');
  const [fixed, setFixed] = useState<[string, string][]>([]);
  const [asOf, setAsOf] = useState('');
  const [terms, setTerms] = useState<AccountTerms>();
  const [trace, setTrace] = useState<string[]>();
  const record = loaded?.record;
  const termsDate = asOf || (record?.snapshot.mode === 'live' ? record.snapshot.businessDate : record?.snapshot.openedOn);

  useEffect(() => {
    if (!section || !termsDate) return;
    let active = true;
    void api.getTerms(id, termsDate).then(value => { if (active) setTerms(value); })
      .catch(failure => { if (active) setError(String(failure)); });
    return () => { active = false; };
  }, [section, termsDate, record?.revision, api, id]);

  useEffect(() => {
    let active = true;
    void api.getAccount(id).then(result => { if (active) setLoaded(result); })
      .catch(failure => { if (active) setError(String(failure)); });
    return () => { active = false; };
  }, [api, id]);

  function select(action: Editor) {
    setAppliedOverride(undefined);
    if (action === 'solve' && loaded?.record.snapshot.mode === 'forecast') {
      setFixed(loaded.record.snapshot.instalments.filter(row => row.fixed).map(row => [row.date, row.amount]));
    }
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
      case 'property':
        action = { kind: 'property', name: message(form, 'property'), from: message(form, 'date'), value: message(form, 'amount') };
        break;
      case 'solve':
        if (new Set(fixed.map(([date]) => date)).size !== fixed.length) {
          setError('Fix each instalment date only once.');
          return;
        }
        action = { kind: 'solve', from: message(form, 'date'), fixed: Object.fromEntries(fixed), adjust_final: form.has('adjust-final') };
        break;
      case 'override': return;
      default:
        action = { kind: editor, to: message(form, 'date') };
        break;
    }
    await requestPreview(action);
  }

  async function requestPreview(action: AccountAction) {
    if (!loaded || busy) return;
    if (action.kind === 'override') {
      setOverridePeriod(action.from + (action.to ? ' to ' + action.to + ' (exclusive)' : ' onward'));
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
      const updated = await api.applyAction(id, loaded.record.revision, previewResource.id);
      if (editor === 'override') {
        setAppliedOverride({ previous: loaded.record.snapshot, period: overridePeriod });
      }
      setLoaded({ ...loaded, record: updated });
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
  const availableTraces = snapshot.mode === 'live'
    ? snapshot.positions.filter(position => snapshot.postings.some(row => row.positions?.[position.name] !== undefined))
    : [];
  const selectedTraces = trace ?? availableTraces.slice(0, 1).map(position => position.name);
  const traces = availableTraces.filter(position => selectedTraces.includes(position.name));
  const visiblePostings = snapshot.mode === 'live' ? snapshot.postings.filter((row, index, rows) =>
    !traces.length || traces.some(({ name }) =>
      normalizeDecimal(row.positions?.[name] ?? '0') !== normalizeDecimal(rows[index - 1]?.positions?.[name] ?? '0'))) : [];
  const businessDate = snapshot.mode === 'live' ? snapshot.businessDate : undefined;
  const forecast = preview?.mode === 'forecast' ? preview.projection : undefined;
  const appliedRows = appliedOverride?.previous.mode === 'live' && snapshot.mode === 'live'
    ? snapshot.postings.slice(appliedOverride.previous.postings.length) : [];
  const overrideComparison = editor === 'override' && preview?.mode === 'forecast' && snapshot.mode === 'forecast'
    ? { before: snapshot.instalments, after: preview.instalments }
    : appliedOverride?.previous.mode === 'forecast' && snapshot.mode === 'forecast'
      ? { before: appliedOverride.previous.instalments, after: snapshot.instalments } : undefined;
  const projectedRows = forecast && 'postings' in forecast ? forecast.postings :
    preview?.mode === 'live' && snapshot.mode === 'live' ? preview.postings.slice(snapshot.postings.length) : [];
  return <>
    <header className="page-title">
      <div><h1>{label}</h1><p>{displayModelName(product.descriptor.name)} · {snapshot.currency} · {businessDate ? 'Business date ' + businessDate : 'Forecast'}</p></div>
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
    <nav className="account-sections" aria-label="Account sections">
      <a href={configuredAccountPath(id)} aria-current={!section ? 'page' : undefined}>{snapshot.mode === 'live' ? 'History' : 'Forecast'}</a>
      <a href={configuredAccountPath(id) + '/terms'} aria-current={section ? 'page' : undefined}>Terms</a>
    </nav>
    <AccountAlert error={error} />
    <PositionSummary positions={snapshot.positions} currency={snapshot.currency} />
    {section && <section className="panel">
      <div className="panel-head"><h2>Account terms</h2>
        <label>As-of date<input type="date" min={snapshot.openedOn} value={termsDate ?? ''} onChange={event => { setTerms(undefined); setError(''); setAsOf(event.target.value); }} /></label>
        {terms && <Button variant="outline" disabled={busy} onClick={() => select('override')}>Add account override</Button>}
        {snapshot.mode === 'live' && product.descriptor.properties.length > 0 && <Button variant="outline" disabled={busy} onClick={() => select('property')}>Set dated property</Button>}
      </div>
      {terms && <div className="panel-body">
        {terms.properties.map(property => <details key={property.name}>
          <summary>{displayModelName(property.name)} · {property.active?.value ?? '—'}</summary>
          <ul>{property.timeline.map(value => <li key={value.effectiveFrom}>{value.effectiveFrom} · {value.value}</li>)}</ul>
        </details>)}
        {terms.overrides.length > 0 && <>
          <h3>Account overrides</h3>
          <ul>{terms.overrides.map(rule => <li key={rule.id}>
            {displayModelName(rule.name)} · {rule.from}{rule.to ? ' to ' + rule.to + ' (exclusive)' : ' onward'} · {rule.active ? 'In effect' : 'Outside effective period'}
          </li>)}</ul>
        </>}
        <h3>Resolved rules</h3>
        <ul>{terms.rules.map(rule => <li key={rule.kind + ':' + rule.name}>{displayModelName(rule.name)} · {displayModelName(rule.kind)} · {displayModelName(rule.source)}</li>)}</ul>
        <EffectiveTerms terms={terms} />
      </div>}
    </section>}
    {editor === 'override' && terms && <section className="panel">
      <div className="panel-head"><h2>Account override</h2></div>
      <AccountOverrideForm options={terms.overrideOptions} openedOn={snapshot.openedOn} effectiveDate={termsDate ?? snapshot.openedOn}
        busy={busy} onPreview={action => void requestPreview(action)} onEdit={() => setPreview(undefined)}
        onCancel={() => { setEditor(undefined); setPreview(undefined); }} />
    </section>}
    {editor && editor !== 'override' && <section className="panel">
      <div className="panel-head"><h2>{actionLabels[editor]}</h2></div>
      <form className="panel-body account-operation-form" key={editor} onSubmit={propose} onInput={() => setPreview(undefined)}>
        <div className="field-grid">
          {editor === 'property' && <>
            <label>Property<select name="property" disabled={busy}>{product.descriptor.properties.map(name =>
              <option key={name} value={name}>{displayModelName(name)}</option>)}</select></label>
            <label>Value<input name="amount" inputMode="decimal" required disabled={busy} /></label>
          </>}
          {editor === 'post' && <>
            <label>Transaction type<select name="type" disabled={busy}>
              {product.descriptor.transactionTypes.map(type => <option key={type} value={type}>{displayModelName(type)}</option>)}
            </select></label>
            <label>Amount<input name="amount" inputMode="decimal" disabled={busy} required /></label>
          </>}
          <label>{editor === 'post' ? 'Value date' : editor === 'property' ? 'Effective from' : editor === 'advance' ? 'Target business date' : editor === 'solve' ? 'Solve from' : 'Forecast through'}
            <input type="date" name="date" disabled={busy} required
              defaultValue={editor === 'post' ? businessDate : editor === 'property' ? termsDate : editor === 'solve' ? snapshot.openedOn : undefined}
              max={editor === 'post' ? businessDate : undefined} />
          </label>
          {editor === 'solve' && <label className="inline-checkbox"><input type="checkbox" name="adjust-final" defaultChecked disabled={busy} /> Adjust final instalment</label>}
        </div>
        {editor === 'solve' && <>
          {fixed.map(([date, amount], index) => <div className="inline-form" key={index}>
            <label>Instalment {index + 1}<select value={date} disabled={busy} onChange={event => {
              setFixed(items => items.map((item, i) => i === index ? [event.target.value, amount] : item));
              setPreview(undefined);
            }}>{snapshot.mode === 'forecast' && snapshot.instalments.map(row => <option key={row.date}>{row.date}</option>)}</select></label>
            <label>Fixed amount {index + 1}<input value={amount} inputMode="decimal" required disabled={busy}
              onChange={event => { setFixed(items => items.map((item, i) => i === index ? [date, event.target.value] : item)); setPreview(undefined); }} /></label>
            <Button type="button" variant="outline" disabled={busy} onClick={() => { setFixed(items => items.filter((_, i) => i !== index)); setPreview(undefined); }}>Unfix</Button>
          </div>)}
          <Button type="button" variant="outline" disabled={busy || snapshot.mode !== 'forecast' || fixed.length >= snapshot.instalments.length} onClick={() => {
            const row = snapshot.mode === 'forecast' && snapshot.instalments.find(candidate => !fixed.some(([date]) => date === candidate.date));
            if (row) { setFixed([...fixed, [row.date, row.amount]]); setPreview(undefined); }
          }}>Fix an instalment</Button>
        </>}
        <div className="actions"><Button type="submit" disabled={busy}>Preview</Button>
          <Button type="button" variant="outline" disabled={busy} onClick={() => { setEditor(undefined); setPreview(undefined); }}>Cancel</Button></div>
      </form>
    </section>}
    {preview && <section className="panel">
      <div className="panel-head"><h2>Preview</h2>
        {editor === 'override' && <span>{overridePeriod}</span>}
        {preview.mode === 'live' && editor !== 'override' && <span className="date-text">{preview.businessDate}</span>}</div>
      <div className="panel-body">
        <PositionSummary positions={forecast && 'positions' in forecast ? forecast.positions : preview.positions} currency={snapshot.currency} />
        {forecast && 'payment' in forecast && <p>Regular payment {formatAccountAmount(forecast.payment, snapshot.currency)} · Final payment {formatAccountAmount(forecast.finalPayment, snapshot.currency)} · Ending position {formatAccountAmount(forecast.endingPosition, snapshot.currency)}</p>}
      </div>
      {projectedRows.length > 0 && <PostingTable rows={projectedRows} currency={snapshot.currency} operations={preview.mode === 'live' ? preview.operations : []} />}
      {editor === 'override' && preview.mode === 'live' && projectedRows.length === 0 &&
        <p className="panel-body">This effective period changes no posted transactions.</p>}
      {editor === 'override' && overrideComparison && <OverrideSchedule {...overrideComparison} currency={snapshot.currency} />}
      {editor !== 'forecast' && <div className="panel-footer"><Button onClick={() => void apply()} disabled={busy}>Apply preview</Button></div>}
    </section>}
    {appliedOverride && <section className="panel">
      <div className="panel-head"><h2>Override applied</h2><span>{appliedOverride.period}</span></div>
      {snapshot.mode === 'live' && (appliedRows.length > 0
        ? <PostingTable rows={appliedRows} currency={snapshot.currency} operations={snapshot.operations} />
        : <p className="panel-body">This effective period changed no posted transactions.</p>)}
      {overrideComparison && <OverrideSchedule {...overrideComparison} currency={snapshot.currency} />}
    </section>}
    {!section && (snapshot.mode === 'live' ? <section className="panel">
      <div className="panel-head"><h2>Posting history</h2>
        {availableTraces.length > 0 && <DropdownMenu.Root>
          <DropdownMenu.Trigger asChild><Button variant="outline" size="sm">
            Trace positions ({traces.length}) <ChevronDown aria-hidden="true" />
          </Button></DropdownMenu.Trigger>
          <DropdownMenu.Portal><DropdownMenu.Content className="trace-menu" align="end" sideOffset={6}>
            {availableTraces.map(({ name }) => <DropdownMenu.CheckboxItem key={name} className="trace-menu-item"
              checked={selectedTraces.includes(name)} onSelect={event => event.preventDefault()}
              onCheckedChange={checked => setTrace(checked ? [...selectedTraces, name] : selectedTraces.filter(item => item !== name))}>
              <span className="trace-menu-check"><DropdownMenu.ItemIndicator><Check size={14} /></DropdownMenu.ItemIndicator></span>
              {displayModelName(name)}
            </DropdownMenu.CheckboxItem>)}
          </DropdownMenu.Content></DropdownMenu.Portal>
        </DropdownMenu.Root>}
      </div>
      <PostingTable rows={visiblePostings} operations={snapshot.operations} traces={traces} currency={snapshot.currency} />
    </section> : snapshot.instalments.length > 0 && <section className="panel">
      <div className="panel-head"><h2>Instalment schedule</h2></div>
      <PagedRows rows={snapshot.instalments} columns={<tr><th>Due date</th><th>Status</th><th className="numeric">Current</th>{preview?.mode === 'forecast' && <th className="numeric">Preview</th>}</tr>}>
        {(row, index) => {
          const proposed = preview?.mode === 'forecast' ? preview.instalments[index] : undefined;
          const slot = proposed ?? row;
          return <tr key={row.date}><td className="date-text">{row.date}</td><td>{slot.fixed ? 'Fixed' : slot.adjusted ? 'Adjusted' : 'Calculated'}</td><td className="numeric">{formatAccountAmount(row.amount, snapshot.currency)}</td>{proposed && <td className="numeric">{formatAccountAmount(proposed.amount, snapshot.currency)}</td>}</tr>;
        }}
      </PagedRows>
    </section>)}
  </>;
}

type Instalment = Extract<AccountView, { mode: 'forecast' }>['instalments'][number];

function OverrideSchedule({ before, after, currency }: { before: Instalment[]; after: Instalment[]; currency: string }) {
  const previous = new Map(before.map(row => [row.date, row.amount]));
  const revised = new Map(after.map(row => [row.date, row.amount]));
  const dates = [...new Set([...previous.keys(), ...revised.keys()])].sort()
    .filter(date => {
      const old = previous.get(date);
      const next = revised.get(date);
      return old === undefined || next === undefined || normalizeDecimal(old) !== normalizeDecimal(next);
    });
  return <>
    <div className="panel-body"><h3>Revised instalment schedule</h3>
      <p>{dates.length ? dates.length + ' changed instalments' : 'No instalment amounts changed.'}</p>
    </div>
    {dates.length > 0 && <PagedRows rows={dates}
      columns={<tr><th>Due date</th><th className="numeric">Previous</th><th className="numeric">Revised</th></tr>}>
      {date => <tr key={date}><td className="date-text">{date}</td>
        {[previous.get(date), revised.get(date)].map((amount, index) => <td key={index} className="numeric">
          {amount === undefined ? '—' : formatAccountAmount(amount, currency)}
        </td>)}
      </tr>}
    </PagedRows>}
  </>;
}
