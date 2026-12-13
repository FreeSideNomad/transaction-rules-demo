import { StrictMode, useEffect, useState, type FormEvent } from 'react';
import { createRoot } from 'react-dom/client';
import { create } from 'zustand';
import mortgage from '../engine/fixtures/mortgage.json';
import { Button } from './components/ui/button';
import { Calendar } from './components/ui/calendar';
import { engine, type MortgageSolution, type SavingsSnapshot } from './engine-api';
import { readSavings, saveSavings } from './persistence';
import './styles.css';

type Page = 'accounts' | 'savings' | 'mortgage' | 'account-type' | 'calendar';

const useNavigation = create<{page: Page; go: (page: Page) => void}>(set => ({
  page: 'accounts',
  go: page => set({ page }),
}));

function Notice({ text }: {text: string}) {
  return text ? <p role="status" className="notice">{text}</p> : null;
}

function Savings() {
  const [current, setCurrent] = useState<{ revision: number; snapshot: SavingsSnapshot }>();
  const [preview, setPreview] = useState<SavingsSnapshot>();
  const [kind, setKind] = useState<'deposit' | 'margin'>('deposit');
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const saved = await readSavings();
        const initial = saved ?? { revision: 0, snapshot: await engine.call('open_savings', undefined) };
        if (active) setCurrent(initial);
      } catch (error) {
        if (active) setStatus(String(error));
      }
    })();
    return () => { active = false; };
  }, []);

  async function propose(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!current) return;
    const values = new FormData(event.currentTarget);
    const date = String(values.get('date'));
    const value = String(values.get('value'));
    const change = kind === 'deposit'
      ? { kind, date, amount: value }
      : { kind, date, value };
    setBusy(true);
    setPreview(undefined);
    setStatus('');
    try {
      const { state, history } = current.snapshot;
      setPreview(await engine.call('preview_savings', { state, history, change }));
    } catch (error) {
      setStatus(String(error));
    } finally {
      setBusy(false);
    }
  }

  async function apply() {
    if (!current || !preview) return;
    setBusy(true);
    try {
      const saved = await saveSavings(preview, current.revision);
      setCurrent(saved);
      setPreview(undefined);
      setStatus('Posted and saved to this browser.');
    } catch (error) {
      setStatus(String(error));
    } finally {
      setBusy(false);
    }
  }

  const snapshot = preview ?? current?.snapshot;
  const rows = preview ? preview.ledger.slice(current?.snapshot.ledger.length) : snapshot?.ledger;
  return <>
    <p className="eyebrow">Live account · Open day January 4, 2027</p>
    <h1>Tiered Savings</h1>
    <Notice text={status} />
    {snapshot && <div className="metrics">
      <section><span>Balance</span><strong>{snapshot.balance}</strong></section>
      <section><span>Accrued interest</span><strong>{snapshot.accrued}</strong></section>
    </div>}
    <section className="panel">
      <div className="actions">
        <Button variant={kind === 'deposit' ? 'default' : 'outline'} onClick={() => { setKind('deposit'); setPreview(undefined); }}>Backdate deposit</Button>
        <Button variant={kind === 'margin' ? 'default' : 'outline'} onClick={() => { setKind('margin'); setPreview(undefined); }}>Backdate margin change</Button>
      </div>
      <form onSubmit={propose} key={kind}>
        <label>Effective date<input name="date" type="date" defaultValue="2027-01-02" min="2027-01-01" max="2027-01-04" required /></label>
        <label>{kind === 'deposit' ? 'Deposit amount' : 'Annual margin (decimal)'}<input name="value" inputMode="decimal" defaultValue={kind === 'deposit' ? '10000' : '0.0365'} required /></label>
        <Button disabled={busy || !current}>Preview change</Button>
      </form>
    </section>
    <section className="panel">
      <h2>{preview ? 'Preview postings' : 'Posted history'}</h2>
      {rows && <table>
        <thead><tr><th>Value date</th><th>Posting</th><th>Origin</th><th>Amount</th></tr></thead>
        <tbody>{rows.map(row => <tr key={row.sequence}>
          <td>{row.valueDate}</td><td>{row.type.replaceAll('_',' ')}</td>
          <td>{row.adjustment ? 'Adjustment' : 'Posted'}</td><td className="numeric">{row.amount}</td>
        </tr>)}</tbody>
      </table>}
      {preview && <div className="actions">
        <Button onClick={() => void apply()} disabled={busy}>Apply change</Button>
        <Button variant="outline" onClick={() => setPreview(undefined)} disabled={busy}>Discard preview</Button>
      </div>}
    </section>
  </>;
}

function Mortgage() {
  const [solution, setSolution] = useState<MortgageSolution>();
  const [status, setStatus] = useState('');
  async function solve(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const fixed = [[String(fields.get('date')), String(fields.get('amount'))]] as [string, string][];
    setStatus('Solving 360 instalments…');
    try {
      const result = await engine.call('solve_mortgage', { fixed, from: '2025-01-15', adjust_final: true });
      setSolution(result);
      setStatus('');
    } catch (error) {
      setStatus(String(error));
    }
  }
  return <>
    <p className="eyebrow">Forecast account · 30-year fixture</p>
    <h1>Fixed Mortgage</h1>
    <Notice text={status} />
    <section className="panel">
      <h2>Fix an instalment</h2>
      <form onSubmit={solve}>
        <label>Instalment date<input name="date" type="date" defaultValue="2025-02-15" required /></label>
        <label>Fixed amount<input name="amount" inputMode="decimal" defaultValue="3000" required /></label>
        <Button>Solve remaining instalments</Button>
      </form>
    </section>
    {solution && <>
      <div className="metrics">
        <section><span>Regular payment</span><strong>{solution.payment}</strong></section>
        <section><span>Final payment</span><strong>{solution.lastPayment}</strong></section>
        <section><span>Ending principal</span><strong>{solution.endingPosition}</strong></section>
      </div>
      <section className="panel">
        <h2>Payment schedule</h2>
        <table><thead><tr><th>Due date</th><th>Payment type</th><th>Amount</th></tr></thead>
          <tbody>{solution.schedule.map(row => <tr key={row.date}><td>{row.date}</td><td>{row.fixed ? 'Fixed' : 'Calculated'}</td><td className="numeric">{row.amount}</td></tr>)}</tbody>
        </table>
      </section>
    </>}
  </>;
}

function AccountType() {
  const [configuration, setConfiguration] = useState(() => JSON.stringify(mortgage, null, 2));
  const [status, setStatus] = useState('');
  async function validate() {
    try {
      const result = await engine.call('validate_account_type', { configuration: JSON.parse(configuration) });
      setStatus('Validated account type ' + result.name + '.');
    } catch (error) {
      setStatus(String(error));
    }
  }
  return <>
    <p className="eyebrow">Product Studio</p>
    <h1>Account Type configuration</h1>
    <section className="panel">
      <label>Account Type JSON<textarea value={configuration} onChange={event => setConfiguration(event.target.value)} spellCheck={false} rows={20} /></label>
      <div className="actions"><Button onClick={() => void validate()}>Validate with Rust</Button></div>
      <Notice text={status} />
    </section>
  </>;
}

const holiday = new Date(2026, 11, 25);
function CalendarStudio() {
  const [selected, setSelected] = useState<Date | undefined>(holiday);
  const holidaySelected = selected?.toDateString() === holiday.toDateString();
  const weekend = !!selected && [0, 6].includes(selected.getDay());
  return <>
    <p className="eyebrow">Product Studio · Sample calendar</p>
    <h1>United Kingdom</h1>
    <section className="panel">
      <Calendar mode="single" defaultMonth={holiday} selected={selected} onSelect={setSelected}
        weekStartsOn={1} fixedWeeks showOutsideDays modifiers={{ holiday, weekend: { dayOfWeek: [0, 6] } }}
        modifiersClassNames={{ holiday: 'calendar-holiday', weekend: 'calendar-weekend' }} />
      <p role="status">{selected
        ? selected.toLocaleDateString('en-GB', { dateStyle: 'long' }) + ' · ' +
          (holidaySelected ? 'Christmas Day' : weekend ? 'Weekend' : 'Working day')
        : 'Select a day to inspect its status.'}</p>
    </section>
  </>;
}

function App() {
  const { page, go } = useNavigation();
  const studio = page === 'account-type' || page === 'calendar';
  return <div className="shell">
    <header><a href="#accounts" onClick={event => { event.preventDefault(); go('accounts'); }} className="brand"><span>TR</span> Transaction Rules</a>
      <nav aria-label="Workspaces">
        <Button variant={studio ? 'outline' : 'default'} onClick={() => go('accounts')}>Accounts</Button>
        <Button variant={studio ? 'default' : 'outline'} onClick={() => go('account-type')}>Product Studio</Button>
      </nav>
    </header>
    <aside aria-label="Workspace navigation">
      <p className="eyebrow">{studio ? 'Configuration' : 'Accounts'}</p>
      {studio
        ? <><Button variant="ghost" onClick={() => go('account-type')}>Account types</Button><Button variant="ghost" onClick={() => go('calendar')}>Calendars</Button></>
        : <><Button variant="ghost" onClick={() => go('accounts')}>All accounts</Button><Button variant="ghost" onClick={() => go('savings')}>Tiered Savings</Button><Button variant="ghost" onClick={() => go('mortgage')}>Fixed Mortgage</Button></>}
    </aside>
    <main>
      {page === 'accounts' && <><p className="eyebrow">Accounts workspace</p><h1>Accounts</h1><section className="panel">
        <h2>Sample accounts</h2><div className="actions"><Button variant="outline" onClick={() => go('savings')}>Tiered Savings</Button><Button variant="outline" onClick={() => go('mortgage')}>Fixed Mortgage</Button></div>
      </section></>}
      {page === 'savings' && <Savings />}
      {page === 'mortgage' && <Mortgage />}
      {page === 'account-type' && <AccountType />}
      {page === 'calendar' && <CalendarStudio />}
    </main>
  </div>;
}

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
