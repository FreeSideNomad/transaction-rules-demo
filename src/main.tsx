import { StrictMode, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { createRoot } from 'react-dom/client';
import {
  ArrowDownToLine, ArrowDownUp, ArrowLeft, ArrowRight, ArrowUpFromLine, ArrowUpRight, CalendarDays,
  CheckCircle2, ChevronLeft, ChevronRight, Code2, FileSliders, Landmark, List, Search, X,
} from 'lucide-react';
import { Dialog } from 'radix-ui';
import { create } from 'zustand';
import mortgage from '../engine/fixtures/mortgage.json';
import { OpenSavingsDialog } from './components/open-savings-dialog';
import { ConfiguredAccountDetail, OpenConfiguredAccount, configuredAccountPath, configuredOpeningPath, displayModelName } from './components/configured-accounts';
import { Button } from './components/ui/button';
import { Calendar } from './components/ui/calendar';
import { PostingDetails, PostingTable, ReplayDetails, SavingsLedger } from './components/savings-postings';
import { SavingsTerms } from './components/savings-terms';
import { browserAccountApi } from './account-browser-api';
import type { PublishedAccountType } from './account-api';
import type { AccountResource } from './account-rest';
import { engine, savedSavingsPayload, savingsProductRevision, type MortgageInputs, type MortgageSolution, type SavingsChange, type SavingsSnapshot } from './engine-api';
import {
  listOpenedSavings, readMortgage, readSavings, saveMortgage, saveSavings, SavingsRevisionConflict,
  type OpenedSavings, type SavedAccount,
} from './persistence';
import './styles.css';

const pages = {
  accounts: { path: 'accounts', label: 'Accounts' },
  savings: { path: 'accounts/tiered-savings', label: 'Tiered Savings' },
  mortgage: { path: 'accounts/fixed-mortgage', label: 'Fixed Mortgage' },
  'configured-account': { path: 'accounts/detail', label: 'Account detail' },
  'configured-opening': { path: 'accounts/new', label: 'Open account' },
  'account-type': { path: 'studio/account-types', label: 'Account types' },
  calendar: { path: 'studio/calendars', label: 'Calendars' },
} as const;
type Page = keyof typeof pages;
type Route = { page: Page; id?: string; section?: 'terms' };

function currentRoute(): Route {
  const path = window.location.hash.replace(/^#\/?/, '').replace(/\/$/, '');
  const openedAccount = /^accounts\/savings\/([0-9a-f-]+)(\/terms)?$/i.exec(path);
  if (openedAccount) return { page: 'savings', id: openedAccount[1], section: openedAccount[2] ? 'terms' : undefined };
  if (path === 'accounts/tiered-savings/terms') return { page: 'savings', section: 'terms' };
  const configured = /^accounts\/(detail|new)\/([0-9a-f-]+)$/i.exec(path);
  if (configured) return { page: configured[1] === 'detail' ? 'configured-account' : 'configured-opening', id: configured[2] };
  return { page: (Object.keys(pages) as Page[]).find(page => pages[page].path === path) ?? 'accounts' };
}

const useNavigation = create<Route>(() => currentRoute());
const accountPages = ['savings', 'mortgage', 'configured-account', 'configured-opening'] as const;
const seedOpenDay = '2027-01-04';
const savingsPath = (id: string) => '#/accounts/savings/' + id;
const accountNumber = (id: string) => 'SAV-' + id.slice(0, 8).toUpperCase();
const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
function currency(value: string) {
  return usd.format(Number(value));
}

function Notice({ text, error = false }: { text: string; error?: boolean }) {
  return text ? <p role={error ? 'alert' : 'status'} className={error ? 'notice error' : 'notice'}>
    {!error && <CheckCircle2 size={16} aria-hidden="true" />}{text}
  </p> : null;
}

function Badge({ children, tone }: { children: ReactNode; tone?: 'live' | 'forecast' | 'adjustment' }) {
  return <span className="badge" data-tone={tone}>{children}</span>;
}

function PageTitle({ title, description, children }: { title: string; description?: string; children?: ReactNode }) {
  return <div className="page-title"><div><h1>{title}</h1>{description && <p>{description}</p>}</div>
    {children && <div className="actions">{children}</div>}
  </div>;
}

type SavingsAction = 'deposit' | 'withdrawal' | 'margin' | 'day_end';
type SavingsPreview = { snapshot: SavingsSnapshot; baseRevision: number; pending?: string };
const actionTitles: Record<SavingsAction, string> = {
  deposit: 'Post a deposit',
  withdrawal: 'Post a withdrawal',
  margin: 'Change interest margin',
  day_end: 'Preview day end',
};

async function loadLiveSavings(id?: string): Promise<SavedAccount | undefined> {
  const saved = await readSavings(id);
  if (!saved) return id ? undefined : { revision: 0, snapshot: await engine.call('open_savings', undefined) };
  if (saved.snapshot.productRevision === savingsProductRevision && saved.snapshot.earliestValueDate) return saved;
  return { ...saved, snapshot: await engine.call('inspect_savings', savedSavingsPayload(saved.snapshot)) };
}

function Savings({ id, businessDateTarget, section }: { id?: string; businessDateTarget: HTMLDivElement | null; section?: 'terms' }) {
  const [current, setCurrent] = useState<SavedAccount>();
  const [missing, setMissing] = useState(false);
  const [preview, setPreview] = useState<SavingsPreview>();
  const [kind, setKind] = useState<SavingsAction>();
  const [marginDraft, setMarginDraft] = useState<{ date: string; value: string }>();
  const [detailSequence, setDetailSequence] = useState<string>();
  const [latestPosting, setLatestPosting] = useState<string>();
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [onlyAdjustments, setOnlyAdjustments] = useState(false);
  const changeTrigger = useRef<HTMLButtonElement | null>(null);
  const sheet = useRef<HTMLDivElement | null>(null);
  const sheetTitle = useRef<HTMLHeadingElement | null>(null);

  useEffect(() => {
    let active = true;
    void loadLiveSavings(id).then(account => {
      if (!active) return;
      if (account) setCurrent(account);
      else setMissing(true);
    }).catch(failure => { if (active) setError(String(failure)); });
    return () => { active = false; };
  }, [id]);

  useEffect(() => {
    if (!detailSequence) return;
    sheet.current?.scrollTo(0, 0);
    sheetTitle.current?.focus({ preventScroll: true });
  }, [detailSequence]);

  function closeSheet() {
    setKind(undefined);
    setDetailSequence(undefined);
    setPreview(undefined);
    setError('');
  }

  function openAction(action: SavingsAction, trigger: HTMLButtonElement, margin?: { date: string; value: string }) {
    changeTrigger.current = trigger;
    setError('');
    setStatus('');
    setLatestPosting(undefined);
    setPreview(undefined);
    setMarginDraft(margin);
    setKind(action);
  }

  function openDetails(sequence: string, trigger: HTMLButtonElement) {
    changeTrigger.current = trigger;
    setDetailSequence(sequence);
  }

  async function propose(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!current || !kind || kind === 'day_end' || busy) return;
    const values = new FormData(event.currentTarget);
    const date = String(values.get('date'));
    const value = String(values.get('value')).trim();
    const change: SavingsChange = kind === 'margin' ? { kind, date, value } : { kind, date, amount: value };
    setBusy(true);
    setPreview(undefined);
    setError('');
    try {
      const snapshot = await engine.call('preview_savings', { ...savedSavingsPayload(current.snapshot), change });
      setPreview({ snapshot, baseRevision: current.revision });
    } catch (failure) {
      setError(String(failure));
    } finally {
      setBusy(false);
    }
  }

  async function previewDayEnd(targetOpenDate?: string) {
    if (!current || busy) return;
    setBusy(true);
    setPreview(undefined);
    setError('');
    try {
      const result = await engine.call('preview_savings_day_end', {
        ...savedSavingsPayload(current.snapshot),
        target_open_date: targetOpenDate,
      });
      setPreview({ ...result, baseRevision: current.revision });
    } catch (failure) {
      setError(String(failure));
    } finally {
      setBusy(false);
    }
  }

  async function apply() {
    if (!current || !preview || busy) return;
    setBusy(true);
    setError('');
    try {
      const candidate = preview.pending
        ? await engine.call('confirm_savings_day_end', { ...savedSavingsPayload(current.snapshot), pending: preview.pending })
        : preview.snapshot;
      const saved = await saveSavings(candidate, preview.baseRevision, id);
      const firstNew = saved.snapshot.ledger[current.snapshot.ledger.length]?.sequence;
      setCurrent(saved);
      setKind(undefined);
      setPreview(undefined);
      setOnlyAdjustments(false);
      setLatestPosting(firstNew);
      if (kind === 'day_end') {
        setStatus('Day end completed. Business date advanced to ' + saved.snapshot.openDate + '.');
      } else {
        setStatus(kind === 'margin' ? 'Margin change saved.' : 'Transaction posted.');
        if (firstNew) setDetailSequence(firstNew);
      }
    } catch (failure) {
      setError(String(failure));
      if (failure instanceof SavingsRevisionConflict) {
        setPreview(undefined);
        try {
          const fresh = await loadLiveSavings(id);
          if (fresh) setCurrent(fresh);
          else setMissing(true);
        } catch (reloadFailure) {
          setError(String(reloadFailure));
        }
      }
    } finally {
      setBusy(false);
    }
  }

  const snapshot = current?.snapshot;
  const identity = current?.identity;
  const openDay = snapshot?.openDate ?? seedOpenDay;
  const nextDay = new Date(openDay + 'T00:00:00Z');
  nextDay.setUTCDate(nextDay.getUTCDate() + 1);
  const earliestTarget = nextDay.toISOString().split('T')[0];
  const title = identity?.name ?? (id ? 'Savings account' : 'Tiered Savings');
  const historyLink = id ? savingsPath(id) : '#/' + pages.savings.path;
  const description = 'Live account · Open day ' + new Intl.DateTimeFormat('en-US', {
    year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC',
  }).format(new Date(openDay + 'T00:00:00Z'));
  const changes = preview?.snapshot.ledger.slice(snapshot?.ledger.length) ?? [];
  const operation = preview?.snapshot.operations.at(-1);
  if (missing) return <><PageTitle title="Account not found" /><p>This account is unavailable in this browser.</p></>;
  return <>
    {businessDateTarget && snapshot && createPortal(<section className="business-date" aria-label="Account business date">
      <div><p className="business-date-label">Business date</p><time dateTime={openDay}>{openDay}</time></div>
      <Button variant="outline" size="sm" disabled={busy || Boolean(kind)} onClick={event => {
        openAction('day_end', event.currentTarget);
        void previewDayEnd();
      }}><CalendarDays aria-hidden="true" />Preview day end</Button>
    </section>, businessDateTarget)}
    <PageTitle title={title} description={description}>
      <Button variant="outline" disabled={!current || busy} onClick={event => openAction('margin', event.currentTarget)}>
        <FileSliders aria-hidden="true" /> Change margin
      </Button>
      <Button variant="outline" disabled={!current || busy} onClick={event => openAction('withdrawal', event.currentTarget)}>
        <ArrowUpFromLine aria-hidden="true" /> Withdraw
      </Button>
      <Button disabled={!current || busy} onClick={event => openAction('deposit', event.currentTarget)}>
        <ArrowDownToLine aria-hidden="true" /> Post deposit
      </Button>
    </PageTitle>
    <Notice text={status} />
    {latestPosting && <div className="posting-status-link"><Button variant="outline" size="sm" onClick={event => openDetails(latestPosting, event.currentTarget)}>View latest posting</Button></div>}
    {!kind && <Notice text={error} error />}
    <div className="metrics">
      <section><span>Ledger balance</span><strong>{snapshot ? currency(snapshot.balance) : '—'}</strong></section>
      <section><span>Accrued interest</span><strong>{snapshot ? currency(snapshot.accrued) : '—'}</strong></section>
    </div>
    <nav className="account-sections" aria-label="Account sections">
      <a href={historyLink} aria-current={section ? undefined : 'page'}>History</a>
      <a href={historyLink + '/terms'} aria-current={section ? 'page' : undefined}>Terms</a>
    </nav>
    <div hidden={Boolean(section)}>
      <SavingsLedger snapshot={snapshot} onlyAdjustments={onlyAdjustments} setOnlyAdjustments={setOnlyAdjustments} onInspect={openDetails} />
    </div>
    {section && (snapshot ? <SavingsTerms snapshot={snapshot}
      onChangeMargin={(trigger, date, value) => openAction('margin', trigger, { date, value })}
      onInspect={openDetails} /> : <p className="empty" role="status">Loading account…</p>)}
    <Dialog.Root open={Boolean(kind || detailSequence)} onOpenChange={open => { if (!open && !busy) closeSheet(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="sheet-overlay" />
        <Dialog.Content className="sheet" ref={sheet}
          onEscapeKeyDown={event => { if (busy) event.preventDefault(); }}
          onCloseAutoFocus={event => {
            event.preventDefault();
            if (changeTrigger.current?.isConnected) changeTrigger.current.focus();
          }}>
          <div className="sheet-header">
            <div><Dialog.Title ref={sheetTitle} tabIndex={-1}>{kind ? actionTitles[kind] : 'Posting details'}</Dialog.Title>
              <Dialog.Description>{title} · {description}</Dialog.Description></div>
            <Dialog.Close asChild><Button variant="ghost" size="icon" aria-label="Close account panel" disabled={busy}><X /></Button></Dialog.Close>
          </div>
          {kind && kind !== 'day_end' && <form className="sheet-form" key={kind} onSubmit={propose}
            onInput={() => { setPreview(undefined); setError(''); }}>
            <div className="field-grid">
              <label>{kind === 'margin' ? 'Effective date' : 'Value date'}
                <input name="date" type="date" defaultValue={marginDraft?.date ?? openDay} min={snapshot?.earliestValueDate}
                  max={kind === 'margin' ? undefined : openDay} disabled={busy} required />
              </label>
              <label>{kind === 'margin' ? 'Annual margin (decimal)' : kind === 'withdrawal' ? 'Withdrawal amount (USD)' : 'Deposit amount (USD)'}
                <input name="value" inputMode="decimal" defaultValue={kind === 'margin' ? marginDraft?.value ?? '0.0365' : ''} disabled={busy} required />
              </label>
            </div>
            <p className="hint">{kind === 'margin' ? 'Enter a decimal fraction. For example, 0.0365 represents 3.65%.' :
              'Earliest value date: ' + (snapshot?.earliestValueDate ?? openDay) + '. A value date before the business date replays affected postings.'}</p>
            <Button type="submit" variant="outline" disabled={busy || !current}>{busy && !preview ? 'Calculating…' : 'Preview change'}</Button>
          </form>}
          {kind === 'day_end' && <form className="sheet-form" onSubmit={event => {
            event.preventDefault();
            const target = new FormData(event.currentTarget).get('target');
            if (typeof target === 'string') void previewDayEnd(target);
          }} onInput={() => { setPreview(undefined); setError(''); }}>
            <div className="field-grid">
              <label>Target business date
                <input key={openDay} name="target" type="date" defaultValue={earliestTarget} min={earliestTarget}
                  aria-describedby="day-end-target-hint" disabled={busy} required />
              </label>
            </div>
            <p className="hint" id="day-end-target-hint">Each day before the target date is closed. The target date becomes the new open day.</p>
            {!preview && <Button type="submit" variant="outline" disabled={busy}>
              {busy ? 'Calculating…' : 'Preview day ends'}
            </Button>}
          </form>}
          {kind && <Notice text={error} error />}
          {preview && <section className="sheet-results">
            <div className="panel-head"><div><h2>{kind === 'day_end' ? 'Projected day-end postings' : 'Preview postings'}</h2>
              <p>{kind === 'day_end' ? `Business date ${openDay} → ${preview.snapshot.openDate}` : 'Projected account positions'}</p></div></div>
            {snapshot && <dl className="posting-facts preview-positions">
              <div><dt>Ledger balance</dt><dd>{currency(snapshot.balance)} → {currency(preview.snapshot.balance)}</dd></div>
              <div><dt>Accrued interest</dt><dd>{currency(snapshot.accrued)} → {currency(preview.snapshot.accrued)}</dd></div>
            </dl>}
            {changes.length ? <PostingTable rows={changes} /> : <p className="empty">This change produces no new postings.</p>}
            {operation && <div className="preview-replay"><ReplayDetails operation={operation} ledger={changes} /></div>}
            <div className="sheet-footer">
              <Dialog.Close asChild><Button variant="outline" disabled={busy}>Cancel</Button></Dialog.Close>
              <Button onClick={() => void apply()} disabled={busy}>{busy ? 'Applying…' : kind === 'day_end' ? 'Run day ends' : kind === 'margin' ? 'Apply margin change' : 'Confirm posting'}</Button>
            </div>
          </section>}
          {detailSequence && snapshot && <PostingDetails snapshot={snapshot} sequence={detailSequence} onSelect={setDetailSequence} />}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  </>;
}

const mortgageBaseline: MortgageInputs = { fixed: [], from: '2025-01-15', adjust_final: true };

function Mortgage() {
  const [baseline, setBaseline] = useState<MortgageSolution>();
  const [solution, setSolution] = useState<MortgageSolution>();
  const [inputs, setInputs] = useState<MortgageInputs>(mortgageBaseline);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [page, setPage] = useState(0);
  const rowsPerPage = 12;

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const [initial, saved] = await Promise.all([
          engine.call('solve_mortgage', mortgageBaseline), readMortgage(),
        ]);
        if (!active) return;
        if (saved) {
          try {
            const restored = await engine.call('restore_mortgage', { state: saved.state });
            if (!active) return;
            setInputs(saved.inputs);
            setSolution(restored);
            setStatus('Saved scenario restored.');
          } catch (failure) {
            if (active) setError(String(failure));
          }
        }
        if (active) setBaseline(initial);
      } catch (failure) {
        if (active) setError(String(failure));
      }
    }
    void load();
    return () => { active = false; };
  }, []);

  function changeInputs(next: MortgageInputs) {
    setInputs(next);
    setSolution(undefined);
    setStatus('');
    setError('');
  }

  function editFixed(index: number, next: [string, string]) {
    changeInputs({ ...inputs, fixed: inputs.fixed.map((item, i) => i === index ? next : item) });
  }

  function addFixed() {
    const slot = baseline?.schedule.find(row => inputs.fixed.every(([date]) => row.date !== date));
    if (slot) changeInputs({ ...inputs, fixed: [...inputs.fixed, [slot.date, slot.amount]] });
  }

  async function solve(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    setStatus('');
    setBusy(true);
    try {
      const result = await engine.call('solve_mortgage', inputs);
      setPage(0);
      setSolution(result);
    } catch (failure) {
      setError(String(failure));
    } finally {
      setBusy(false);
    }
  }
  async function save() {
    if (!solution) return;
    setBusy(true);
    setError('');
    setStatus('');
    try {
      await saveMortgage({ state: solution.state, inputs });
      setStatus('Scenario saved to this browser.');
    } catch (failure) {
      setError(String(failure));
    } finally {
      setBusy(false);
    }
  }

  const rows = solution?.schedule ?? baseline?.schedule ?? [];
  const pagesOfResults = Math.ceil(rows.length / rowsPerPage);
  return <>
    <PageTitle title="Fixed Mortgage" description="Forecast account · 30-year term" />
    <section className="panel">
      <div className="panel-head"><div><h2>Instalment solver</h2><p>Fix individual payments and compare the recalculated schedule with the original forecast.</p></div></div>
      <form className="panel-body account-operation-form" onSubmit={solve}>
        <div className="inline-form">
          <label>Solve from<input type="date" value={inputs.from} min={mortgageBaseline.from}
            max={baseline?.schedule.at(-1)?.date} disabled={!baseline || busy} required
            onChange={event => changeInputs({ ...inputs, from: event.target.value })} /></label>
          <label className="inline-checkbox"><input type="checkbox" checked={inputs.adjust_final}
            disabled={!baseline || busy} onChange={event => changeInputs({ ...inputs, adjust_final: event.target.checked })} />
            Adjust final instalment to pay off exactly</label>
        </div>
        {inputs.fixed.map(([date, amount], index) => <div className="inline-form mortgage-fixed" key={index}>
          <label>Fixed date {index + 1}<input type="date" value={date} disabled={busy} required
            onChange={event => editFixed(index, [event.target.value, amount])} /></label>
          <label>Fixed amount {index + 1} (USD)<input value={amount} inputMode="decimal" disabled={busy} required
            onChange={event => editFixed(index, [date, event.target.value])} /></label>
          <Button variant="outline" type="button" aria-label={'Unfix instalment ' + (index + 1)} disabled={busy}
            onClick={() => changeInputs({ ...inputs, fixed: inputs.fixed.filter((_, i) => i !== index) })}>Unfix</Button>
        </div>)}
        <div className="actions">
          <Button variant="outline" type="button" disabled={!baseline || busy || inputs.fixed.length >= baseline.schedule.length}
            onClick={addFixed}>Fix an instalment</Button>
          <Button type="submit" disabled={!baseline || busy}>Solve remaining instalments</Button>
          {solution && <Button variant="outline" type="button" disabled={busy} onClick={() => void save()}>Save scenario</Button>}
          {(!baseline && !error || busy) && <span role="status" className="hint">{!baseline ? 'Loading forecast…' : 'Working…'}</span>}
        </div>
      </form>
    </section>
    <Notice text={error} error />
    <Notice text={status} />
    {baseline && <>
      <div className="metrics">
        <section><span>Regular payment</span><strong>{currency((solution ?? baseline).payment)}</strong>
          {solution && <span>Baseline {currency(baseline.payment)}</span>}</section>
        <section><span>Total payments</span><strong>{currency((solution ?? baseline).totalPayments)}</strong>
          {solution && <span>Baseline {currency(baseline.totalPayments)}</span>}</section>
        <section><span>Ending principal</span><strong>{currency((solution ?? baseline).endingPosition)}</strong>
          {solution && <span>Baseline {currency(baseline.endingPosition)}</span>}</section>
      </div>
      <section className="panel">
        <div className="panel-head"><div><h2>Payment schedule</h2><p>{rows.length} instalments</p></div></div>
        <div className="table-scroll"><table><thead><tr><th>Due date</th><th>Payment type</th><th className="numeric">Baseline (USD)</th>
          {solution && <th className="numeric">Scenario (USD)</th>}</tr></thead>
          <tbody>{rows.slice(page * rowsPerPage, (page + 1) * rowsPerPage).map((row, index) => <tr key={row.date}>
            <td className="date-text">{row.date}</td>
            <td>{row.fixed ? <Badge tone="forecast">{Number(row.amount) === 0 ? 'Payment holiday' : 'Fixed'}</Badge> :
              row.adjusted ? <Badge tone="adjustment">Adjusted</Badge> : 'Calculated'}</td>
            <td className="numeric">{currency(baseline.schedule[page * rowsPerPage + index].amount)}</td>
            {solution && <td className="numeric">{currency(row.amount)}</td>}
          </tr>)}</tbody>
        </table></div>
        <div className="panel-footer"><span>Page {page + 1} of {pagesOfResults}</span><div className="actions">
          <Button variant="outline" size="icon-sm" aria-label="Previous schedule page" disabled={page === 0} onClick={() => setPage(page - 1)}><ChevronLeft /></Button>
          <Button variant="outline" size="icon-sm" aria-label="Next schedule page" disabled={page + 1 >= pagesOfResults} onClick={() => setPage(page + 1)}><ChevronRight /></Button>
        </div></div>
      </section>
    </>}
  </>;
}

function AccountType() {
  const [configuration, setConfiguration] = useState(() => JSON.stringify(mortgage, null, 2));
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [published, setPublished] = useState<PublishedAccountType[]>([]);
  useEffect(() => {
    let active = true;
    void browserAccountApi.listTypes().then(revisions => { if (active) setPublished(revisions); })
      .catch(failure => { if (active) setError(String(failure)); });
    return () => { active = false; };
  }, []);
  async function validate(publish = false) {
    setBusy(true);
    setStatus('');
    setError('');
    try {
      const model: unknown = JSON.parse(configuration);
      if (publish) {
        const revision = await browserAccountApi.publishType(model);
        setPublished(revisions => [...revisions, revision]);
        setStatus('Published ' + displayModelName(revision.descriptor.name) + '.');
      } else {
        const descriptor = await browserAccountApi.describeType(model);
        setStatus('Validated ' + displayModelName(descriptor.name) + '.');
      }
    } catch (failure) {
      setError(String(failure));
    } finally {
      setBusy(false);
    }
  }
  return <>
    <PageTitle title="Account types" description="Inspect and validate the configuration that drives an account.">
      <Button variant="outline" onClick={() => void validate()} disabled={busy}><CheckCircle2 />Validate configuration</Button>
      <Button onClick={() => void validate(true)} disabled={busy}>Publish revision</Button>
    </PageTitle>
    <Notice text={status} /><Notice text={error} error />
    <section className="panel">
      <div className="panel-head"><div className="inline-icon"><Code2 size={17} /><h2>Account Type configuration</h2></div><Badge>JSON</Badge></div>
      <label className="code-field"><span className="sr-only">Account Type JSON</span><textarea value={configuration}
        onChange={event => { setConfiguration(event.target.value); setStatus(''); setError(''); }}
        spellCheck={false} rows={22} disabled={busy} /></label>
    </section>
    {published.length > 0 && <section className="panel">
      <div className="panel-head"><h2>Published revisions</h2></div>
      <div className="table-scroll"><table><thead><tr><th>Account Type</th><th>Revision</th><th>Modes</th><th><span className="sr-only">Action</span></th></tr></thead>
        <tbody>{published.map(revision => <tr key={revision.product_revision}>
          <td>{displayModelName(revision.descriptor.name)}</td><td className="date-text">{revision.product_revision.slice(0, 8)}</td>
          <td>{revision.descriptor.modes.map(displayModelName).join(', ')}</td>
          <td><a className="row-link" href={configuredOpeningPath(revision.product_revision)}>Open account <ArrowRight size={16} /></a></td>
        </tr>)}</tbody>
      </table></div>
    </section>}
  </>;
}

const holiday = new Date(2026, 11, 25);
function CalendarStudio() {
  const [selected, setSelected] = useState<Date | undefined>(holiday);
  const isHoliday = selected?.toDateString() === holiday.toDateString();
  const weekend = Boolean(selected && [0, 6].includes(selected.getDay()));
  const status = isHoliday ? 'Christmas Day' : weekend ? 'Weekend' : 'Working day';
  return <>
    <PageTitle title="United Kingdom" description="Bank holidays and business days" />
    <div className="calendar-layout">
      <section className="panel">
        <div className="panel-head"><h2>Business calendar</h2></div>
        <div className="calendar-body"><Calendar mode="single" defaultMonth={holiday} selected={selected} onSelect={setSelected}
          weekStartsOn={1} fixedWeeks showOutsideDays modifiers={{ holiday, weekend: { dayOfWeek: [0, 6] } }}
          modifiersClassNames={{ holiday: 'calendar-holiday', weekend: 'calendar-weekend' }} />
        </div>
      </section>
      <section className="panel calendar-details">
        <div className="panel-head"><h2>Date details</h2></div>
        <div className="panel-body" role="status">{selected ? <>
          <p className="selected-date">{selected.toLocaleDateString('en-GB', { dateStyle: 'full' })}</p>
          <Badge tone={isHoliday ? 'adjustment' : weekend ? undefined : 'live'}>{status}</Badge>
        </> : <p>Select a day to inspect its status.</p>}</div>
      </section>
    </div>
  </>;
}

function Accounts() {
  const [query, setQuery] = useState('');
  const [mode, setMode] = useState('');
  const [balance, setBalance] = useState('10000');
  const [opened, setOpened] = useState<OpenedSavings[]>([]);
  const [configured, setConfigured] = useState<AccountResource[]>([]);
  const [productNames, setProductNames] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    void Promise.all([readSavings(), listOpenedSavings(), browserAccountApi.listAccounts(), browserAccountApi.listTypes()]).then(([saved, created, generic, revisions]) => {
      if (!active) return;
      if (saved) setBalance(saved.snapshot.balance);
      setOpened(created);
      setConfigured(generic);
      setProductNames(Object.fromEntries(revisions.map(revision => [revision.product_revision, displayModelName(revision.descriptor.name)])));
    }).catch(failure => { if (active) setError(String(failure)); });
    return () => { active = false; };
  }, []);
  const records = [
    ...configured.map(account => ({
      path: configuredAccountPath(account.id), label: account.label, id: account.id.slice(0, 8),
      type: productNames[account.snapshot.productRevision] ?? 'Account',
      mode: displayModelName(account.snapshot.mode), amount: account.snapshot.positions[0]?.amount,
      position: account.snapshot.positions[0]?.name && displayModelName(account.snapshot.positions[0].name),
      icon: Landmark,
    })),
    ...opened.map(({ identity, snapshot }) => ({
      path: savingsPath(identity.id), label: identity.name, id: accountNumber(identity.id), type: 'Savings', mode: 'Live', amount: snapshot.balance, icon: Landmark,
    })),
    { path: '#/' + pages.savings.path, label: pages.savings.label, id: 'SAV-001', type: 'Savings', mode: 'Live', amount: balance, icon: Landmark },
    { path: '#/' + pages.mortgage.path, label: pages.mortgage.label, id: 'MTG-001', type: 'Mortgage', mode: 'Forecast', amount: '500000', icon: ArrowDownUp },
  ] as const;
  const filtered = records.filter(record => (!mode || mode === record.mode) &&
    (record.label + ' ' + record.id).toLowerCase().includes(query.trim().toLowerCase()));
  return <>
    <PageTitle title="Accounts" description="Open an account to review postings, apply changes, or forecast payments.">
      <OpenSavingsDialog onOpened={id => { window.location.hash = savingsPath(id); }} />
    </PageTitle>
    <Notice text={error} error />
    <section className="panel accounts-panel">
      <div className="directory-toolbar">
        <label className="search-field"><Search size={17} aria-hidden="true" /><span className="sr-only">Search accounts</span>
          <input type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder="Search by account name or ID" />
        </label>
        <label className="select-field"><span className="sr-only">Account mode</span><select value={mode} onChange={event => setMode(event.target.value)}>
          <option value="">All modes</option><option>Live</option><option>Forecast</option>
        </select></label>
      </div>
      {filtered.length ? <div className="table-scroll"><table>
        <thead><tr><th>Account</th><th>Product</th><th>Mode</th><th className="numeric">Position</th><th><span className="sr-only">Open</span></th></tr></thead>
        <tbody>{filtered.map(record => <tr key={record.path}>
          <td><a className="account-link" href={record.path}>
            <span className="account-icon"><record.icon size={18} aria-hidden="true" /></span>
            <span><strong>{record.label}</strong><small>{record.id}</small></span>
          </a></td>
          <td>{record.type}</td><td><Badge tone={record.mode === 'Live' ? 'live' : 'forecast'}>{record.mode}</Badge></td>
          <td className="numeric">{'position' in record
            ? (record.position ? <>{record.amount}<small className="position-label">{record.position}</small></> : '—')
            : currency(record.amount)}</td>
          <td><a className="row-link" href={record.path} aria-label={'Open ' + record.label}><ArrowRight size={17} /></a></td>
        </tr>)}</tbody>
      </table></div> : <p className="empty">No accounts match your search.</p>}
      <div className="panel-footer"><span role="status">{filtered.length} of {records.length} accounts</span></div>
    </section>
  </>;
}

function App() {
  const { page, id, section } = useNavigation();
  const [businessDateTarget, setBusinessDateTarget] = useState<HTMLDivElement | null>(null);
  useEffect(() => {
    const sync = () => useNavigation.setState(currentRoute(), true);
    window.addEventListener('hashchange', sync);
    return () => window.removeEventListener('hashchange', sync);
  }, []);
  useEffect(() => { window.scrollTo(0, 0); }, [page, id]);
  const studio = page === 'account-type' || page === 'calendar';
  const navItems = [
    { label: 'Account workspace', links: [{ page: 'accounts', icon: List, label: 'All accounts' }] },
    { label: 'Product Studio', links: [
      { page: 'account-type', icon: FileSliders, label: 'Account types' },
      { page: 'calendar', icon: CalendarDays, label: 'Calendars' },
    ] },
  ] as const;
  return <div className="shell">
    <a className="skip-link" href="#workspace-content" onClick={event => {
      event.preventDefault(); document.getElementById('workspace-content')?.focus();
    }}>Skip to content</a>
    <aside className="sidebar">
      <a href="#/accounts" className="brand"><span className="brand-mark"><Landmark size={19} /></span>
        <span>Transaction Rules</span>
      </a>
      <nav aria-label="Workspace navigation" className="workspace-nav">
        {navItems.map(group => <div className="nav-group" key={group.label}>
          <p>{group.label}</p>
          {group.links.map(item => <a key={item.page} href={'#/' + pages[item.page].path}
            aria-current={page === item.page ? 'page' : undefined}
            data-section-active={item.page === 'accounts' && accountPages.some(account => account === page) || undefined}>
            <item.icon size={17} aria-hidden="true" />{item.label}</a>)}
        </div>)}
      </nav>
      <div className="business-date-slot" ref={setBusinessDateTarget} />
      <div className="sidebar-footer"><span className="engine-dot" /> Engine 0.3.1</div>
    </aside>
    <div className="workspace">
      <header className="topbar">
        <nav aria-label="Breadcrumb">
          {page === 'accounts' ? <span aria-current="page">Accounts</span> : <>
            {studio ? <span>Product Studio</span> : <a href="#/accounts">Accounts</a>}
            <ChevronRight size={14} aria-hidden="true" /><span aria-current="page">{pages[page].label}</span>
          </>}
        </nav>
        <a className="source-link" href="https://github.com/FreeSideNomad/transaction-rules-demo" target="_blank" rel="noreferrer">Source <ArrowUpRight size={15} /></a>
      </header>
      <main id="workspace-content" tabIndex={-1}>
        {accountPages.some(account => account === page) && <a href="#/accounts" className="back-link"><ArrowLeft size={15} /> All accounts</a>}
        {page === 'accounts' && <Accounts />}
        {page === 'savings' && <Savings id={id} section={section} key={id ?? 'seed'} businessDateTarget={businessDateTarget} />}
        {page === 'mortgage' && <Mortgage />}
        {page === 'configured-account' && id && <ConfiguredAccountDetail id={id} api={browserAccountApi} key={id} />}
        {page === 'configured-opening' && id && <OpenConfiguredAccount revision={id} api={browserAccountApi} key={id} />}
        {page === 'account-type' && <AccountType />}
        {page === 'calendar' && <CalendarStudio />}
      </main>
    </div>
  </div>;
}

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
