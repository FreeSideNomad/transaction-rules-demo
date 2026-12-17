import { CalendarBindingLinks } from './studio/calendar-binding-links';
import { EffectiveTerms } from './effective-terms';
import { Badge, TermGroup, TermList, TermRow, TermSection } from './term-list';
import { DropdownMenu } from 'radix-ui';
import { Check, ChevronDown } from 'lucide-react';
import { formatMoney, normalizeDecimal } from '../lib/account-money';
import { Money } from './money';
import {
  formatUnitValue, groupRules, isAccrual, labelOf, originLabels, originOf, positionLabel, propertyLabel, ruleKindLabel, ruleLabel, sourceLabel, transactionLabel,
  type Display, type Origin,
} from '../lib/presentation';
import { displayModelName } from '../lib/model-name';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  AccountHttpError, type AccountApi, type AccountChart as AccountChartResource, type AccountDetailResource,
  type AccountTerms, type AccountView, type OpeningForm as OpeningFormValues,
  type PreviewResource, type PublishedAccountType,
} from '../account-api';
import { ledgerView } from '../lib/ledger-view';
import { OpeningForm } from './opening-form';
import { studioPaths } from './studio/studio-routes';
import { actionsFor } from './account-actions';
import { AccountActionDialog } from './account-action-dialog';
import { OverrideSchedule, PagedRows, PositionSummary, PostingTable } from './posting-table';
import { hasSchedule, instalmentRowClass, instalmentStatus, instalmentsOf, nextInstalment, type Instalment } from '../lib/instalments';
import { Button } from './ui/button';
import { ActionDialog } from './action-dialog';
import { useTour } from './tour/tour-provider';
import { AccountComparisonSection } from './account-comparison';
import { AccountChart } from './account-chart';
import { drawable } from '../lib/chart';
import { chartsEnabled } from '../lib/features';

import { configuredAccountPath } from './account-paths';
export { configuredAccountPath };
export const configuredOpeningPath = (revision: string) => '#/accounts/new/' + revision;

export { displayModelName };

export function AccountAlert({ error }: { error: string }) {
  return error ? <p className="notice error" role="alert">{error}</p> : null;
}

/** A live account leads with its next payment. A forecast run is not persisted, so its positions stay at the opening values; the first instalment says more. */
function summaryInstalment(display: Display, snapshot: AccountView) {
  const label = display.overview.summary_instalment?.label;
  const first = nextInstalment(snapshot);
  return label && first ? { label, amount: first.amount } : undefined;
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
  const [confirming, setConfirming] = useState(false);
  const [confirmError, setConfirmError] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    let active = true;
    void api.getType(revision).then(record => { if (active) setProduct(record); })
      .catch(failure => { if (active) setError(String(failure)); });
    return () => { active = false; };
  }, [api, revision]);

  function clear() {
    setCandidate(undefined);
    setConfirming(false);
    setConfirmError('');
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
    setConfirmError('');
    try {
      const saved = await api.openAccount(candidate.label, candidate.preview.id);
      setConfirming(false);
      window.location.hash = configuredAccountPath(saved.id);
    } catch (failure) {
      setConfirmError(String(failure));
      setBusy(false);
    }
  }

  const display = product?.display;
  const snapshot = candidate?.preview.snapshot;
  return <>
    <header className="page-title"><div><h1>Open account</h1>
      {display && <p>{display.account_type.label}</p>}</div></header>
    <AccountAlert error={error} />
    {display && <OpeningForm display={display} busy={busy} errors={fieldErrors} onEdit={clear} submitTour="opening:review"
      onSubmit={(label, form) => void review(label, form)} />}
    {display && candidate && snapshot && <section className="panel">
      <div className="panel-head"><h2>Opening preview</h2></div>
      <div className="panel-body">
        <PositionSummary positions={snapshot.positions} currency={snapshot.currency} display={display} />
        {candidate.preview.opening && <DerivedTerms display={display} opening={candidate.preview.opening} currency={snapshot.currency} />}
        {hasSchedule(snapshot) && <OpeningSchedule instalments={instalmentsOf(snapshot)} currency={snapshot.currency} />}
      </div>
      {snapshot.mode === 'live' && <PostingTable rows={snapshot.postings} display={display} currency={snapshot.currency} />}
      <div className="panel-footer"><Button type="button" disabled={busy} data-tour="opening:confirm"
        onClick={event => { event.currentTarget.focus(); setConfirming(true); }}>Open account</Button></div>
    </section>}
    {display && candidate && snapshot && confirming && <ActionDialog open title="Open account" busy={busy} error={confirmError}
      onOpenChange={next => { if (!next) { setConfirming(false); setConfirmError(''); } }}
      summary={`Opens "${candidate.label}" as ${display.account_type.label}${snapshot.openedOn ? `, opened ${snapshot.openedOn}` : ''}.`}
      primary={{ label: 'Open account', onClick: () => void open() }} initialFocus="primary" />}
  </>;
}

export function ConfiguredAccountDetail({ id, api, section: requested, other, period, at }: {
  id: string; api: AccountApi; section?: 'terms' | 'compare' | 'schedule'; other?: string;
  /** Limits the History ledger to the value dates of a chart point's period. */
  period?: { from: string; to: string };
  /** Opens the schedule on the page of the first instalment on or after this date. */
  at?: string;
}) {
  const [loaded, setLoaded] = useState<AccountDetailResource>();
  const [chart, setChart] = useState<AccountChartResource | 'none' | 'failed'>();
  const [chartAttempt, setChartAttempt] = useState(0);
  const [jumps, setJumps] = useState(0);
  const [editorId, setEditorId] = useState<string>();
  const [error, setError] = useState('');
  const tour = useTour().active;
  const tourInitial = tour?.accountId === id ? tour.prefill : undefined;

  const [appliedOverride, setAppliedOverride] = useState<{ previous: AccountDetailResource['record']['snapshot']; period: string }>();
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
    if ((requested !== 'terms' && !overriding) || !termsDate) return;
    let active = true;
    void api.getTerms(id, termsDate).then(value => { if (active) setTerms(value); })
      .catch(failure => { if (active) setError(String(failure)); });
    return () => { active = false; };
  }, [requested, overriding, termsDate, record?.revision, api, id]);

  useEffect(() => {
    let active = true;
    void api.getAccount(id).then(result => { if (active) setLoaded(result); })
      .catch(failure => { if (active) setError(String(failure)); });
    return () => { active = false; };
  }, [api, id]);

  // The chart is drawn on the History section only, and read again whenever the account
  // changes; an Account Type without one, or a chart without a span to draw, has no chart.
  // A reload keeps the previous chart on screen until the new one arrives.
  // Charts are behind a feature toggle, off by default (src/lib/features.ts): off, none is asked for.
  const [charts] = useState(() => chartsEnabled());
  const chartShown = charts && (requested === undefined || (requested === 'schedule' && !!record
    && !(record.snapshot.mode === 'live' && hasSchedule(record.snapshot))));
  useEffect(() => { setChart(undefined); }, [id]);
  useEffect(() => {
    if (record?.revision === undefined || !chartShown) return;
    let active = true;
    void api.getChart(id).then(value => { if (active) setChart(drawable(value) ? value : 'none'); })
      .catch(failure => {
        if (active) setChart(failure instanceof AccountHttpError && failure.status === 404 && failure.code === 'no_chart' ? 'none' : 'failed');
      });
    return () => { active = false; };
  }, [api, id, record?.revision, chartAttempt, chartShown]);

  function select(action: Display['actions'][number]) {
    setAppliedOverride(undefined);
    setEditorId(action.id);
    setError('');
  }

  function closeEditor() { setEditorId(undefined); }

  if (!loaded) return error ? <AccountAlert error={error} /> : <p role="status">Loading account…</p>;
  const { product, product: { display }, record: { snapshot, label } } = loaded;
  // An account with no schedule has no Schedule section; its URL falls back to the default one.
  const section = requested === 'schedule' && !(snapshot.mode === 'live' && hasSchedule(snapshot)) ? undefined : requested;
  const { rows: ledgerRows, traces, availableTraces, origins, showAccruals } = snapshot.mode === 'live'
    ? ledgerView(snapshot.postings, snapshot.positions, display, { trace, origins: originChoice, showAccruals: accrualChoice })
    : { rows: [], traces: [], availableTraces: [], origins: originChoice ?? display.ledger.default_filters.origins, showAccruals: accrualChoice ?? display.ledger.default_filters.show_accruals };
  const visiblePostings = period ? ledgerRows.filter(row => period.from <= row.valueDate && row.valueDate <= period.to) : ledgerRows;
  const selectedTraces = traces.map(position => position.name);
  const businessDate = snapshot.mode === 'live' ? snapshot.businessDate : undefined;
  const appliedRows = appliedOverride?.previous.mode === 'live' && snapshot.mode === 'live'
    ? snapshot.postings.slice(appliedOverride.previous.postings.length) : [];
  const overrideComparison = appliedOverride && hasSchedule(appliedOverride.previous) && hasSchedule(snapshot)
    ? { before: instalmentsOf(appliedOverride.previous), after: instalmentsOf(snapshot) } : undefined;
  const actionButton = (action: Display['actions'][number]) =>
    <Button key={action.id} variant="outline" data-tour={'action:' + action.id}
      onClick={event => { event.currentTarget.focus(); select(action); }}>{action.label}</Button>;
  return <>
    <header className="page-title">
      <div><h1>{label}</h1><p>{display.account_type.label} · {snapshot.currency} · {businessDate ? 'Business date ' + businessDate : 'Forecast'}</p>
        <p className="revision-line"><a href={studioPaths.revision(product.product_revision)}>{display.account_type.label} · revision {product.number}</a></p>
        {product.calendars && product.calendars.length > 0 && <p className="revision-line">Calendars: <CalendarBindingLinks bindings={product.calendars} /></p>}</div>
      <div className="actions">{actionsFor(display, snapshot.mode, 'header').map(actionButton)}</div>
    </header>
    <nav className="account-sections" aria-label="Account sections">
      <a data-tour="nav:history" href={configuredAccountPath(id)} aria-current={!section ? 'page' : undefined}>{snapshot.mode === 'live' ? 'History' : 'Forecast'}</a>
      <a data-tour="nav:terms" href={configuredAccountPath(id) + '/terms'} aria-current={section === 'terms' ? 'page' : undefined}>Terms</a>
      {snapshot.mode === 'live' && <a data-tour="nav:compare" href={configuredAccountPath(id) + '/compare'} aria-current={section === 'compare' ? 'page' : undefined}>Compare</a>}
      {snapshot.mode === 'live' && hasSchedule(snapshot) && <a data-tour="nav:schedule" href={configuredAccountPath(id) + '/schedule'} aria-current={section === 'schedule' ? 'page' : undefined}>Schedule</a>}
    </nav>
    <AccountAlert error={error} />
    <PositionSummary positions={snapshot.positions} currency={snapshot.currency} display={display} featured
      instalment={summaryInstalment(display, snapshot)} />
    {!section && charts && (chart === undefined ? <div className="panel chart-skeleton" aria-hidden="true" />
      : chart === 'failed' ? <p className="panel panel-body chart-error">The chart could not be loaded. <button type="button" onClick={() => { setChart(undefined); setChartAttempt(n => n + 1); }}>Retry</button></p>
        : chart !== 'none' && <div className="panel account-chart-panel"><div className="panel-body">
          <AccountChart id={id} chart={chart} currency={snapshot.currency}
            live={snapshot.mode === 'live'} hasSchedule={snapshot.mode === 'live' && hasSchedule(snapshot)} onNavigate={() => setJumps(n => n + 1)} /></div></div>)}
    {section === 'compare' && snapshot.mode === 'live' && <div data-tour="comparison"><AccountComparisonSection id={id} revision={product.product_revision}
      display={display} currency={snapshot.currency} positions={snapshot.positions} other={other} api={api} /></div>}
    {section === 'schedule' && snapshot.mode === 'live' && hasSchedule(snapshot) && <ScheduleTable key={at} rows={instalmentsOf(snapshot)} display={display} currency={snapshot.currency} at={at} />}
    {section === 'terms' && <section className="panel">
      <div className="panel-head"><h2>Account terms</h2>
        {/* The action dialogs take their dates from this one. */}
        <label>As-of date<input type="date" min={snapshot.openedOn} value={termsDate ?? ''}
          onChange={event => { setTerms(undefined); setError(''); setAsOf(event.target.value); }} /></label>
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
    {editor && (!overriding || terms) && <AccountActionDialog key={editor.id} action={editor} account={loaded} api={api} asOf={termsDate}
      overrideOptions={terms?.overrideOptions}
      initial={tourInitial?.control === editor.id ? tourInitial.values : undefined}
      onApplied={(updated, applied) => {
        if (applied?.kind === 'override') {
          setAppliedOverride({ previous: loaded.record.snapshot, period: applied.from + (applied.to ? ' to ' + applied.to + ' (exclusive)' : ' onward') });
        }
        if (tour?.accountId === id) tour.applied(loaded.record, updated);
        setLoaded(current => current && { ...current, record: updated });
      }}
      onRejected={message => { if (tour?.accountId === id) tour.refused(message); }}
      onClose={closeEditor} />}
    {appliedOverride && <section className="panel">
      <div className="panel-head"><h2>Override applied</h2><span>{appliedOverride.period}</span></div>
      {snapshot.mode === 'live' && (appliedRows.length > 0
        ? <PostingTable rows={appliedRows} allRows={snapshot.postings} display={display} currency={snapshot.currency} operations={snapshot.operations} />
        : <p className="panel-body">This effective period changed no posted transactions.</p>)}
      {overrideComparison && <OverrideSchedule {...overrideComparison} currency={snapshot.currency} />}
    </section>}
    {!section && (snapshot.mode === 'live' ? <section className="panel" data-tour="ledger">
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
      {period && <LedgerPeriod id={id} period={period} settled={!charts || chart !== undefined} jumps={jumps} />}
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
    </section> : <ScheduleTable rows={instalmentsOf(snapshot)} display={display} currency={snapshot.currency} />)}
  </>;
}

/** The period a posted chart point limits the ledger to. A jump from the chart brings it into
 * view, as a jump to the schedule does, once the chart above it has its height. */
function LedgerPeriod({ id, period, settled, jumps }: { id: string; period: { from: string; to: string }; settled: boolean; jumps: number }) {
  const line = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (settled) line.current?.scrollIntoView({ block: 'start' });
  }, [period.from, period.to, settled, jumps]);
  return <p className="ledger-period" ref={line}>Showing {period.from} to {period.to} · <a href={configuredAccountPath(id)}>Show all</a></p>;
}

const scheduleHeadings: Record<string, string> = { due_date: 'Due date', status: 'Status', amount: 'Current' };

/** The instalment schedule of an account with an instalment rule; posted rows are history. */
function ScheduleTable({ rows, display, currency, at }: { rows: Instalment[]; display: Display; currency: string; at?: string }) {
  const panel = useRef<HTMLElement>(null);
  // A jump from a projected chart point centres the first instalment of its period.
  useEffect(() => {
    if (!at) return;
    const first = rows.find(slot => slot.date >= at);
    if (first) panel.current?.querySelector(`tr[data-date="${first.date}"]`)?.scrollIntoView({ block: 'center' });
    // Only on arrival: a re-render with new rows must not pull the page back.
  }, [at]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!rows.length) return null;
  return <section className="panel" data-tour="schedule" ref={panel}>
    <div className="panel-head"><h2>Instalment schedule</h2></div>
    <PagedRows rows={rows} startAt={at ? slot => slot.date >= at : undefined} columns={<tr>
      {display.schedule.columns.map(column => <th key={column} className={column === 'amount' ? 'numeric' : undefined}>{scheduleHeadings[column]}</th>)}
    </tr>}>
      {slot => <tr key={slot.date} data-date={slot.date} className={instalmentRowClass(slot)}>
        {display.schedule.columns.map(column => column === 'due_date' ? <td key={column} className="date-text">{slot.date}</td>
          : column === 'status' ? <td key={column}>{instalmentStatus(slot)}</td>
            : <td key={column} className="numeric">{formatMoney(slot.amount, currency)}</td>)}
      </tr>}
    </PagedRows>
  </section>;
}
