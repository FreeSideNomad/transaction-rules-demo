import { CalendarBindingLinks } from './studio/calendar-binding-links';
import { AccountOverrideForm } from './account-override-form';
import { EffectiveTerms } from './effective-terms';
import { Badge, TermGroup, TermList, TermRow, TermSection } from './term-list';
import { DropdownMenu } from 'radix-ui';
import { Check, ChevronDown } from 'lucide-react';
import { formatMoney, normalizeDecimal } from '../lib/account-money';
import { Money } from './money';
import { formatPositionAmount } from '../lib/position-amount';
import {
  formatUnitValue, groupRules, isAccrual, labelOf, originLabels, originOf, positionLabel, propertyLabel, ruleKindLabel, ruleLabel, sourceLabel, transactionLabel,
  type Display, type Origin,
} from '../lib/presentation';
import { displayModelName } from '../lib/model-name';
import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import {
  AccountHttpError, AccountRevisionConflict, type AccountAction, type AccountApi, type AccountDetailResource, type AccountOpening,
  type AccountOperation, type AccountPosting, type AccountTerms, type AccountView, type OpeningForm as OpeningFormValues,
  type PreviewResource, type PublishedAccountType,
} from '../account-api';
import { childrenBySequence, movedPositions, parentOf, withTriggeringParents } from '../lib/posting-tree';
import { OpeningForm } from './opening-form';
import { studioRevisionPath } from './studio/studio-paths';
import { ActionFields, actionsFor, buildAction } from './account-actions';
import { Button } from './ui/button';
import { AccountComparisonSection } from './account-comparison';

export const configuredAccountPath = (id: string) => '#/accounts/detail/' + id;
export const configuredOpeningPath = (revision: string) => '#/accounts/new/' + revision;

export { displayModelName };

export function AccountAlert({ error }: { error: string }) {
  return error ? <p className="notice error" role="alert">{error}</p> : null;
}

/** `featured` keeps the overview to the positions the Account Type features. Previews show them all. */
function PositionSummary({ positions, currency, display, featured = false, instalment }: {
  positions: AccountView['positions']; currency: string; display: Display; featured?: boolean;
  /** Leads the overview with the Account Type's summary instalment, as the Accounts list does. */
  instalment?: { label: string; amount: string };
}) {
  const shown = featured
    ? display.overview.featured_positions.flatMap(name => positions.filter(position => position.name === name))
    : positions;
  const money = (position: AccountView['positions'][number]) =>
    formatPositionAmount(display, position.name, position.amount, currency, position.fullPrecision);
  return <div className="metrics">{instalment && <section>
    <span>{instalment.label}</span><strong className="money">{formatMoney(instalment.amount, currency)}</strong>
  </section>}{shown.map(position => <section key={position.name}>
    <span>{positionLabel(display, position.name)}</span><strong className="money">{money(position)}</strong>
  </section>)}</div>;
}

/** A forecast run is not persisted, so its positions stay at the opening values; the first instalment says more. */
function summaryInstalment(display: Display, snapshot: AccountView) {
  const label = display.overview.summary_instalment?.label;
  const first = snapshot.mode === 'forecast' && 'instalments' in snapshot ? snapshot.instalments[0] : undefined;
  return label && first ? { label, amount: first.amount } : undefined;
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

const columnHeadings: Record<string, string> = {
  value_date: 'Value date', action_date: 'Action date', transaction_type: 'Posting', origin: 'Origin',
};

/** The ledger columns of the Account Type. A running column shows when its position is traced. */
function PostingTable({ rows, allRows = rows, display, operations = [], traces = [], currency, empty = 'No postings.' }: {
  rows: AccountPosting[]; allRows?: AccountPosting[]; display: Display; operations?: AccountOperation[]; traces?: AccountView['positions'];
  currency: string; empty?: string;
}) {
  if (!rows.length) return <p className="empty">{empty}</p>;
  const adjustments = Object.assign({}, ...operations.map(operation => operation.adjustments)) as AccountOperation['adjustments'];
  const sorted = rows.toSorted((a, b) => (a.actionDate ?? '').localeCompare(b.actionDate ?? '') || a.valueDate.localeCompare(b.valueDate));
  const listed = display.ledger.columns.filter(column => !column.startsWith('running:') ||
    traces.some(position => 'running:' + position.name === column));
  // Positions traced from the menu without a column of their own follow the listed ones.
  const columns = [...listed, ...traces.map(position => 'running:' + position.name).filter(column => !listed.includes(column))];
  const children = childrenBySequence(allRows);
  const running = (column: string) => traces.find(position => 'running:' + position.name === column);

  function heading(column: string) {
    const position = running(column);
    if (position) return 'Running ' + positionLabel(display, position.name);
    return column === 'amount' ? 'Amount (' + currency + ')' : columnHeadings[column];
  }

  function cell(column: string, row: AccountPosting) {
    const adjusted = row.adjustment ? adjustments[row.sequence] ?? row.legacyAdjustment : undefined;
    const position = running(column);
    if (position) {
      const amount = row.positions?.[position.name];
      return amount === undefined ? '—' : formatPositionAmount(display, position.name, amount, currency, position.fullPrecision);
    }
    switch (column) {
      case 'value_date': return row.valueDate;
      case 'action_date': return row.actionDate ?? '—';
      case 'transaction_type': {
        const triggered = children.get(row.sequence) ?? [];
        const parent = parentOf(allRows, row);
        return <>{transactionLabel(display, row.type)}{adjusted && <details>
          <summary>Adjustment details</summary>
          Previously {formatMoney(adjusted.previousAmount, currency, { precision: row.fullPrecision ? 'full' : 'standard' })} · Recalculated {formatMoney(adjusted.recalculatedAmount, currency, { precision: row.fullPrecision ? 'full' : 'standard' })}
        </details>}{triggered.length > 0 && <details>
          <summary>Triggered postings ({triggered.length})</summary>
          <ul>{triggered.map(child => <li key={child.sequence}>
            {[transactionLabel(display, child.type) + ' ' + formatMoney(child.amount, currency, { precision: child.fullPrecision ? 'full' : 'standard' }),
              movedPositions(allRows, child).map(name => positionLabel(display, name)).join(', ')].filter(Boolean).join(' · ')}
          </li>)}</ul>
        </details>}{parent && <span className="posting-parent">Triggered by {transactionLabel(display, parent.type)}</span>}</>;
      }
      case 'origin': return originLabels[originOf(row)];
      default: return formatMoney(row.amount, currency, { precision: row.fullPrecision ? 'full' : 'standard' });
    }
  }

  const cellClass = (column: string) =>
    column === 'value_date' || column === 'action_date' ? 'date-text'
      : column === 'amount' || column.startsWith('running:') ? 'numeric' : undefined;

  return <PagedRows rows={sorted} columns={<tr>{columns.map(column =>
    <th key={column} className={column === 'amount' || column.startsWith('running:') ? 'numeric' : undefined}>{heading(column)}</th>)}</tr>}>
    {row => <tr key={row.sequence}>{columns.map(column =>
      <td key={column} className={cellClass(column)}>{cell(column, row)}</td>)}</tr>}
  </PagedRows>;
}

/** A unit value, with money wrapped so it stays on one line in tabular figures. */
function UnitValue({ value, unit, currency }: { value: string; unit: string | undefined; currency: string }) {
  return unit === 'currency' ? <Money amount={value} currency={currency} /> : <>{formatUnitValue(value, unit, currency)}</>;
}

function DerivedTerms({ display, opening, currency }: {
  display: Display; opening: NonNullable<PreviewResource['opening']>; currency: string;
}) {
  const { inputs, steps } = opening;
  const solved = steps.some(step => step.kind === 'solve');
  const terms: { label: string; value: ReactNode }[] = [
    ...display.properties.flatMap(({ name, label, unit }) => {
      const value = inputs.properties?.[name];
      // A zero the recipe fixes ahead of a solve is a placeholder for the solved instalment, not a term.
      const placeholder = solved && display.opening.properties[name]?.source === 'fixed' && value !== undefined && /^0*(\.0*)?$/.test(value);
      return value === undefined || placeholder ? [] : [{ label, value: <UnitValue value={value} unit={unit} currency={currency} /> }];
    }),
    ...display.dates.flatMap(({ name, label }) => {
      const value = inputs.dates?.[name];
      return value === undefined ? [] : [{ label, value }];
    }),
  ];
  const posting = inputs.opening_posting;
  if (posting) {
    terms.push({ label: transactionLabel(display, posting.transaction_type), value: <Money amount={posting.amount} currency={currency} /> });
  }
  if (inputs.calendars?.length) {
    terms.push({ label: 'Account calendars', value: inputs.calendars.map(name => labelOf(display.opening.calendars.available, name)).join(', ') });
  }
  if (!terms.length) return null;
  return <>
    <h3>Derived terms</h3>
    <dl className="posting-facts">{terms.map(term => <div key={term.label}><dt>{term.label}</dt><dd>{term.value}</dd></div>)}</dl>
  </>;
}

/** What the opening's schedule looks like, before the account is opened. */
function OpeningSchedule({ instalments, currency }: { instalments: Instalment[]; currency: string }) {
  if (!instalments.length) return null;
  const [first] = instalments;
  const last = instalments[instalments.length - 1];
  return <>
    <h3>Schedule preview</h3>
    <dl className="posting-facts">
      <div><dt>First instalment</dt><dd><Money amount={first.amount} currency={currency} /></dd></div>
      <div><dt>Instalments</dt><dd>{instalments.length}, from {first.date} to {last.date}</dd></div>
    </dl>
    <div className="table-scroll"><table>
      <thead><tr><th>Due date</th><th className="numeric">Amount</th></tr></thead>
      <tbody>{instalments.slice(0, 3).map(row => <tr key={row.date}>
        <td className="date-text">{row.date}</td><td className="numeric">{formatMoney(row.amount, currency)}</td>
      </tr>)}</tbody>
    </table></div>
  </>;
}

export function OpenConfiguredAccount({ revision, api }: { revision: string; api: AccountApi }) {
  const [product, setProduct] = useState<PublishedAccountType>();
  const [candidate, setCandidate] = useState<{ label: string; preview: PreviewResource }>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    let active = true;
    void api.getType(revision).then(record => { if (active) setProduct(record); })
      .catch(failure => { if (active) setError(String(failure)); });
    return () => { active = false; };
  }, [api, revision]);

  function clear() {
    setCandidate(undefined);
    setError('');
    setFieldErrors({});
  }

  async function review(label: string, form: OpeningFormValues) {
    if (busy) return;
    clear();
    if (!label) { setFieldErrors({ '/label': 'Enter an account name.' }); return; }
    setBusy(true);
    try {
      setCandidate({ label, preview: await api.previewOpeningForm(revision, form) });
    } catch (failure) {
      if (failure instanceof AccountHttpError && failure.diagnostics.length) {
        const byPath: Record<string, string> = {};
        for (const { path, message } of failure.diagnostics) byPath[path] = byPath[path] ? byPath[path] + ' ' + message : message;
        setFieldErrors(byPath);
      } else {
        setError(String(failure));
      }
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

  const display = product?.display;
  const snapshot = candidate?.preview.snapshot;
  return <>
    <header className="page-title"><div><h1>Open account</h1>
      {display && <p>{display.account_type.label}</p>}</div></header>
    <AccountAlert error={error} />
    {display && <OpeningForm display={display} busy={busy} errors={fieldErrors} onEdit={clear}
      onSubmit={(label, form) => void review(label, form)} />}
    {display && candidate && snapshot && <section className="panel">
      <div className="panel-head"><h2>Opening preview</h2></div>
      <div className="panel-body">
        <PositionSummary positions={snapshot.positions} currency={snapshot.currency} display={display} />
        {candidate.preview.opening && <DerivedTerms display={display} opening={candidate.preview.opening} currency={snapshot.currency} />}
        {snapshot.mode === 'forecast' && <OpeningSchedule instalments={snapshot.instalments} currency={snapshot.currency} />}
      </div>
      {snapshot.mode === 'live' && <PostingTable rows={snapshot.postings} display={display} currency={snapshot.currency} />}
      <div className="panel-footer"><Button type="button" onClick={() => void open()} disabled={busy}>Open account</Button></div>
    </section>}
  </>;
}

export function ConfiguredAccountDetail({ id, api, section, other }: { id: string; api: AccountApi; section?: 'terms' | 'compare'; other?: string }) {
  const [loaded, setLoaded] = useState<AccountDetailResource>();
  const [editorId, setEditorId] = useState<string>();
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
  const [originChoice, setOrigins] = useState<Origin[]>();
  const [accrualChoice, setShowAccruals] = useState<boolean>();
  const record = loaded?.record;
  const editor = loaded?.product.display.actions.find(action => action.id === editorId);
  const overriding = editor?.kind === 'override';
  const termsDate = asOf || (record?.snapshot.mode === 'live' ? record.snapshot.businessDate : record?.snapshot.openedOn);

  useEffect(() => {
    if ((section !== 'terms' && !overriding) || !termsDate) return;
    let active = true;
    void api.getTerms(id, termsDate).then(value => { if (active) setTerms(value); })
      .catch(failure => { if (active) setError(String(failure)); });
    return () => { active = false; };
  }, [section, overriding, termsDate, record?.revision, api, id]);

  useEffect(() => {
    let active = true;
    void api.getAccount(id).then(result => { if (active) setLoaded(result); })
      .catch(failure => { if (active) setError(String(failure)); });
    return () => { active = false; };
  }, [api, id]);

  function select(action: Display['actions'][number]) {
    setAppliedOverride(undefined);
    if (action.kind === 'solve' && loaded?.record.snapshot.mode === 'forecast') {
      // A type with fixing off sends none, so a solve releases any the account already has.
      const kept = loaded.product.display.schedule.fixable ? loaded.record.snapshot.instalments.filter(row => row.fixed) : [];
      setFixed(kept.map(row => [row.date, row.amount]));
    }
    setEditorId(action.id);
    setPreview(undefined);
    setError('');
  }

  function closeEditor() {
    setEditorId(undefined);
    setPreview(undefined);
  }

  async function propose(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!loaded || !editor || busy) return;
    let action: AccountAction;
    try {
      action = buildAction(editor, new FormData(event.currentTarget));
    } catch (failure) {
      setPreview(undefined);
      setError(String(failure));
      return;
    }
    if (action.kind === 'solve') {
      if (new Set(fixed.map(([date]) => date)).size !== fixed.length) {
        setError('Fix each instalment date only once.');
        return;
      }
      action = { ...action, fixed: Object.fromEntries(fixed) };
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
    if (!loaded || !previewResource || busy || !editor || editor.kind === 'forecast') return;
    setBusy(true);
    setError('');
    try {
      const updated = await api.applyAction(id, loaded.record.revision, previewResource.id);
      if (editor.kind === 'override') {
        setAppliedOverride({ previous: loaded.record.snapshot, period: overridePeriod });
      }
      setLoaded({ ...loaded, record: updated });
      closeEditor();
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
  const { product, product: { display }, record: { snapshot, label } } = loaded;
  const availableTraces = snapshot.mode === 'live'
    ? snapshot.positions.filter(position => snapshot.postings.some(row => row.positions?.[position.name] !== undefined))
    : [];
  const running = display.ledger.columns.flatMap(column => column.startsWith('running:') ? [column.slice('running:'.length)] : []);
  const selectedTraces = trace ?? (running.length ? running : availableTraces.slice(0, 1).map(position => position.name));
  const traces = availableTraces.filter(position => selectedTraces.includes(position.name));
  const origins = originChoice ?? display.ledger.default_filters.origins;
  const showAccruals = accrualChoice ?? display.ledger.default_filters.show_accruals;
  // Filtering only hides rows. Each row keeps the running totals it was posted with, and a change of a
  // traced position is judged against the posting before it, shown or not. Accruals follow their own
  // toggle, except that a trace always has the ones that move its positions.
  const visiblePostings = snapshot.mode === 'live' ? withTriggeringParents(snapshot.postings, (row, index) => {
    const rows = snapshot.postings;
    if (!origins.includes(originOf(row))) return false;
    const movesTrace = traces.some(({ name }) =>
      normalizeDecimal(row.positions?.[name] ?? '0') !== normalizeDecimal(rows[index - 1]?.positions?.[name] ?? '0'));
    if (isAccrual(display, row.type)) return showAccruals || movesTrace;
    return !traces.length || movesTrace;
  }, row => origins.includes(originOf(row))) : [];
  const businessDate = snapshot.mode === 'live' ? snapshot.businessDate : undefined;
  const forecast = preview?.mode === 'forecast' ? preview.projection : undefined;
  const appliedRows = appliedOverride?.previous.mode === 'live' && snapshot.mode === 'live'
    ? snapshot.postings.slice(appliedOverride.previous.postings.length) : [];
  const overrideComparison = overriding && preview?.mode === 'forecast' && snapshot.mode === 'forecast'
    ? { before: snapshot.instalments, after: preview.instalments }
    : appliedOverride?.previous.mode === 'forecast' && snapshot.mode === 'forecast'
      ? { before: appliedOverride.previous.instalments, after: snapshot.instalments } : undefined;
  const projectedRows = forecast && 'postings' in forecast ? forecast.postings :
    preview?.mode === 'live' && snapshot.mode === 'live' ? preview.postings.slice(snapshot.postings.length) : [];
  const projectedAll = forecast && 'postings' in forecast ? forecast.postings : preview?.mode === 'live' ? preview.postings : projectedRows;
  const actionButton = (action: Display['actions'][number]) =>
    <Button key={action.id} variant="outline" onClick={() => select(action)} disabled={busy}>{action.label}</Button>;
  return <>
    <header className="page-title">
      <div><h1>{label}</h1><p>{display.account_type.label} · {snapshot.currency} · {businessDate ? 'Business date ' + businessDate : 'Forecast'}</p>
        <p className="revision-line"><a href={studioRevisionPath(product.product_revision)}>{display.account_type.label} · revision {product.number}</a></p>
        {product.calendars && product.calendars.length > 0 && <p className="revision-line">Calendars: <CalendarBindingLinks bindings={product.calendars} /></p>}</div>
      <div className="actions">{actionsFor(display, snapshot.mode, 'header').map(actionButton)}</div>
    </header>
    <nav className="account-sections" aria-label="Account sections">
      <a href={configuredAccountPath(id)} aria-current={!section ? 'page' : undefined}>{snapshot.mode === 'live' ? 'History' : 'Forecast'}</a>
      <a href={configuredAccountPath(id) + '/terms'} aria-current={section === 'terms' ? 'page' : undefined}>Terms</a>
      {snapshot.mode === 'live' && <a href={configuredAccountPath(id) + '/compare'} aria-current={section === 'compare' ? 'page' : undefined}>Compare</a>}
    </nav>
    <AccountAlert error={error} />
    <PositionSummary positions={snapshot.positions} currency={snapshot.currency} display={display} featured
      instalment={summaryInstalment(display, snapshot)} />
    {section === 'compare' && snapshot.mode === 'live' && <AccountComparisonSection id={id} revision={product.product_revision}
      display={display} currency={snapshot.currency} positions={snapshot.positions} other={other} api={api} />}
    {section === 'terms' && <section className="panel">
      <div className="panel-head"><h2>Account terms</h2>
        {/* The editors take their dates from this one, so a preview made before a change is dropped. */}
        <label>As-of date<input type="date" min={snapshot.openedOn} value={termsDate ?? ''} disabled={busy}
          onChange={event => { setTerms(undefined); setError(''); setPreview(undefined); setAsOf(event.target.value); }} /></label>
        {actionsFor(display, snapshot.mode, 'terms').filter(action => action.kind !== 'override' || terms).map(actionButton)}
      </div>
      {terms && <div className="panel-body terms-body">
        <TermSection title="Account properties">
          <div className="term-details">{terms.properties.map(property => {
            const unit = display.properties.find(item => item.name === property.name)?.unit;
            const shown = (value: string) => <UnitValue value={value} unit={unit} currency={snapshot.currency} />;
            return <details key={property.name} className="term-detail">
              <summary><span className="term-name">{propertyLabel(display, property.name)}</span>
                <span className="term-value numeric">{property.active ? shown(property.active.value) : '—'}</span></summary>
              <dl className="term-list term-timeline">{property.timeline.map(value => <div className="term-row" key={value.effectiveFrom}>
                <dt>From <span className="date-text">{value.effectiveFrom}</span></dt>
                <dd className="term-value numeric">{shown(value.value)}</dd>
              </div>)}</dl>
            </details>;
          })}</div>
        </TermSection>
        {terms.overrides.length > 0 && <TermSection title="Overrides" count={terms.overrides.length}><TermList>
          {terms.overrides.map(rule => <TermRow key={rule.id} name={ruleLabel(display, rule.name)}
            badges={<><Badge>{ruleKindLabel(rule.kind)}</Badge>
              <Badge tone={rule.active ? 'positive' : 'muted'}>{rule.active ? 'In effect' : 'Outside effective period'}</Badge></>}
            value={<span className="date-text">{rule.to ? rule.from + ' to ' + rule.to + ' (exclusive)' : 'From ' + rule.from + ' onward'}</span>} />)}
        </TermList></TermSection>}
        <TermSection title="Resolved rules" count={terms.rules.length}>
          {groupRules(terms.rules).map(group => <TermGroup key={group.kind} title={group.title} count={group.rules.length}>
            <TermList>{group.rules.map(rule => <TermRow key={rule.kind + ':' + rule.name}
              name={ruleLabel(display, rule.name)} badges={<Badge>{sourceLabel(rule.source)}</Badge>} />)}</TermList>
          </TermGroup>)}
        </TermSection>
        <EffectiveTerms terms={terms} display={display} currency={snapshot.currency} />
      </div>}
    </section>}
    {overriding && terms && <section className="panel">
      <div className="panel-head"><h2>Account override</h2></div>
      <AccountOverrideForm options={terms.overrideOptions} openedOn={snapshot.openedOn} effectiveDate={termsDate ?? snapshot.openedOn}
        busy={busy} onPreview={action => void requestPreview(action)} onEdit={() => setPreview(undefined)}
        onCancel={closeEditor} />
    </section>}
    {editor && !overriding && <section className="panel">
      <div className="panel-head"><h2>{editor.label}</h2></div>
      {/* onChange, not onInput: re-rendering between the two would put a select back to its old value. */}
      <form className="panel-body account-operation-form" key={editor.id} onSubmit={propose} onChange={() => setPreview(undefined)}>
        <div className="field-grid">
          <ActionFields action={editor} display={display} currency={snapshot.currency} busy={busy}
            defaults={{ business_date: businessDate, opened_on: snapshot.openedOn, as_of: termsDate }} />
          {editor.kind === 'solve' && <label className="inline-checkbox"><input type="checkbox" name="adjust-final" defaultChecked disabled={busy} /> Adjust final instalment</label>}
        </div>
        {editor.kind === 'solve' && display.schedule.fixable && <>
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
          <Button type="button" variant="outline" disabled={busy} onClick={closeEditor}>Cancel</Button></div>
      </form>
    </section>}
    {preview && <section className="panel">
      <div className="panel-head"><h2>Preview</h2>
        {overriding && <span>{overridePeriod}</span>}
        {preview.mode === 'live' && !overriding && <span className="date-text">{preview.businessDate}</span>}</div>
      <div className="panel-body">
        <PositionSummary positions={forecast && 'positions' in forecast ? forecast.positions : preview.positions} currency={snapshot.currency} display={display} />
        {forecast && 'payment' in forecast && <p>Regular payment <Money amount={forecast.payment} currency={snapshot.currency} /> · Final payment <Money amount={forecast.finalPayment} currency={snapshot.currency} /> · Ending position <Money amount={forecast.endingPosition} currency={snapshot.currency} /></p>}
      </div>
      {projectedRows.length > 0 && <PostingTable rows={projectedRows} allRows={projectedAll} display={display} currency={snapshot.currency} operations={preview.mode === 'live' ? preview.operations : []} />}
      {overriding && preview.mode === 'live' && projectedRows.length === 0 &&
        <p className="panel-body">This effective period changes no posted transactions.</p>}
      {overriding && overrideComparison && <OverrideSchedule {...overrideComparison} currency={snapshot.currency} />}
      {editor?.kind !== 'forecast' && <div className="panel-footer"><Button onClick={() => void apply()} disabled={busy}>Apply preview</Button></div>}
    </section>}
    {appliedOverride && <section className="panel">
      <div className="panel-head"><h2>Override applied</h2><span>{appliedOverride.period}</span></div>
      {snapshot.mode === 'live' && (appliedRows.length > 0
        ? <PostingTable rows={appliedRows} allRows={snapshot.postings} display={display} currency={snapshot.currency} operations={snapshot.operations} />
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
              {positionLabel(display, name)}
            </DropdownMenu.CheckboxItem>)}
          </DropdownMenu.Content></DropdownMenu.Portal>
        </DropdownMenu.Root>}
      </div>
      <div className="ledger-filters">
        <fieldset>
          <legend>Origin</legend>
          {(Object.keys(originLabels) as Origin[]).map(origin => <label key={origin} className="inline-checkbox">
            <input type="checkbox" checked={origins.includes(origin)}
              onChange={event => setOrigins(event.target.checked ? [...origins, origin] : origins.filter(item => item !== origin))} />
            {originLabels[origin]}
          </label>)}
        </fieldset>
        {display.transaction_types.some(type => type.accrual) && <label className="inline-checkbox">
          <input type="checkbox" checked={showAccruals} onChange={event => setShowAccruals(event.target.checked)} />
          Show accruals
        </label>}
      </div>
      <PostingTable rows={visiblePostings} allRows={snapshot.postings} display={display} operations={snapshot.operations} traces={traces} currency={snapshot.currency}
        empty={snapshot.postings.length ? 'No postings match the filters.' : 'No postings.'} />
    </section> : snapshot.instalments.length > 0 && <section className="panel">
      <div className="panel-head"><h2>Instalment schedule</h2></div>
      <PagedRows rows={snapshot.instalments} columns={<tr>
        {display.schedule.columns.map(column => <th key={column} className={column === 'amount' ? 'numeric' : undefined}>{scheduleHeadings[column]}</th>)}
        {preview?.mode === 'forecast' && <th className="numeric">Preview</th>}
      </tr>}>
        {(row, index) => {
          const proposed = preview?.mode === 'forecast' ? preview.instalments[index] : undefined;
          const slot = proposed ?? row;
          return <tr key={row.date}>
            {display.schedule.columns.map(column => column === 'due_date' ? <td key={column} className="date-text">{row.date}</td>
              : column === 'status' ? <td key={column}>{slot.fixed ? 'Fixed' : slot.adjusted ? 'Adjusted' : 'Calculated'}</td>
                : <td key={column} className="numeric">{formatMoney(row.amount, snapshot.currency)}</td>)}
            {proposed && <td className="numeric">{formatMoney(proposed.amount, snapshot.currency)}</td>}
          </tr>;
        }}
      </PagedRows>
    </section>)}
  </>;
}

type Instalment = Extract<AccountView, { mode: 'forecast' }>['instalments'][number];

const scheduleHeadings: Record<string, string> = { due_date: 'Due date', status: 'Status', amount: 'Current' };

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
          {amount === undefined ? '—' : formatMoney(amount, currency)}
        </td>)}
      </tr>}
    </PagedRows>}
  </>;
}
