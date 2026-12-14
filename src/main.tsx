import { formatAccountAmount } from './lib/account-money';
import { StrictMode, useEffect, useState, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import {
  ArrowLeft, ArrowRight, ArrowUpRight, CalendarDays, ChevronRight, FileSliders, Landmark, List, Search,
} from 'lucide-react';
import { create } from 'zustand';
import { ConfiguredAccountDetail, OpenConfiguredAccount, configuredAccountPath } from './components/configured-accounts';
import { Badge, Notice, PageTitle } from './components/page-chrome';
import { AccountTypeEditor } from './components/studio/account-type-editor';
import { AccountTypeList } from './components/studio/account-type-list';
import { RateEditor } from './components/studio/rate-editor';
import { AccountTypeRevision } from './components/studio/account-type-revision';
import { studioTypesPath } from './components/studio/studio-paths';
import { Button } from './components/ui/button';
import { Calendar } from './components/ui/calendar';
import { browserAccountApi } from './account-browser-api';
import type { AccountSummaryResource, AccountTypeDisplay } from './account-api';
import { modeLabels, positionLabel } from './lib/presentation';
import { demoAccountIds } from './demo-catalog';
import { RequestLogPanel } from './components/request-log';
import { onWorkspaceStatus, workerFetch, type WorkspaceStatus } from './worker-fetch';
import './styles.css';

const pages = {
  accounts: { path: 'accounts', label: 'Accounts' },
  'configured-account': { path: 'accounts/detail', label: 'Account detail' },
  'configured-opening': { path: 'accounts/new', label: 'Open account' },
  'account-type': { path: 'studio/account-types', label: 'Account types' },
  'account-type-revision': { path: 'studio/account-types/revision', label: 'Account type revision' },
  'account-type-edit': { path: 'studio/account-types/edit', label: 'Edit Account Type' },
  'account-type-rates': { path: 'studio/account-types/rates', label: 'Edit rates' },
  calendar: { path: 'studio/calendars', label: 'Calendars' },
} as const;
type Page = keyof typeof pages;
type Route = { page: Page; id?: string; section?: 'terms' };

function currentRoute(): Route {
  const path = window.location.hash.replace(/^#\/?/, '').replace(/\/$/, '');
  const configured = /^accounts\/(detail|new)\/([a-z0-9-]+)(\/terms)?$/i.exec(path);
  if (configured) return { page: configured[1] === 'detail' ? 'configured-account' : 'configured-opening', id: configured[2], section: configured[3] ? 'terms' : undefined };
  const demo = demoAccountIds.find(id => path === 'accounts/' + id || path === 'accounts/' + id + '/terms');
  if (demo) return { page: 'configured-account', id: demo, section: path.endsWith('/terms') ? 'terms' : undefined };
  const studioType = /^studio\/account-types\/([^/]+?)(\/edit|\/rates)?$/.exec(path);
  if (studioType) {
    let id: string;
    try {
      id = decodeURIComponent(studioType[1]);
    } catch {
      return { page: 'account-type' };
    }
    if (id === 'new' && !studioType[2]) return { page: 'account-type-edit' };
    if (studioType[2] === '/rates') return { page: 'account-type-rates', id };
    return { page: studioType[2] ? 'account-type-edit' : 'account-type-revision', id };
  }
  return { page: (Object.keys(pages) as Page[]).find(page => pages[page].path === path) ?? 'accounts' };
}

const useNavigation = create<Route>(() => currentRoute());
const accountPages = ['configured-account', 'configured-opening'] as const;
const studioTypePages = ['account-type', 'account-type-revision', 'account-type-edit', 'account-type-rates'] as const;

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
  const [configured, setConfigured] = useState<AccountSummaryResource[]>([]);
  const [displays, setDisplays] = useState<Record<string, AccountTypeDisplay>>({});
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    void Promise.all([browserAccountApi.listAccounts(), browserAccountApi.listTypes()]).then(([generic, revisions]) => {
      if (!active) return;
      setConfigured(generic);
      setDisplays(Object.fromEntries(revisions.map(revision => [revision.product_revision, revision.display])));
    }).catch(failure => { if (active) setError(String(failure)); });
    return () => { active = false; };
  }, []);
  const records = configured.map(account => {
    const display = displays[account.snapshot.productRevision];
    const position = account.snapshot.positions.find(item => item.name === display?.overview.summary_position);
    return {
      path: configuredAccountPath(account.id), label: account.label, id: account.id.slice(0, 8),
      type: display?.account_type.label ?? 'Account',
      mode: modeLabels[account.snapshot.mode],
      amount: position && formatAccountAmount(position.amount, account.snapshot.currency, position.fullPrecision),
      position: position && display && positionLabel(display, position.name),
      icon: Landmark,
    };
  });
  const filtered = records.filter(record => (!mode || mode === record.mode) &&
    (record.label + ' ' + record.id).toLowerCase().includes(query.trim().toLowerCase()));
  return <>
    <PageTitle title="Accounts" description="Open an account to review postings, apply changes, or forecast payments.">
      <a className="back-link" href={studioTypesPath}>Choose an Account Type <ArrowRight size={16} /></a>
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
          <td className="numeric">{record.position ? <>{record.amount}<small className="position-label">{record.position}</small></> : '—'}</td>
          <td><a className="row-link" href={record.path} aria-label={'Open ' + record.label}><ArrowRight size={17} /></a></td>
        </tr>)}</tbody>
      </table></div> : <p className="empty">No accounts match your search.</p>}
      <div className="panel-footer"><span role="status">{filtered.length} of {records.length} accounts</span></div>
    </section>
  </>;
}

function useWorkspaceStatus() {
  const [status, setStatus] = useState<WorkspaceStatus>({ state: 'starting' });
  useEffect(() => onWorkspaceStatus(setStatus), []);
  return status;
}

function WorkspaceGate({ status, children }: { status: WorkspaceStatus; children: ReactNode }) {
  if (status.state === 'ready') return children;
  if (status.state === 'starting') return <p role="status">Opening the workspace…</p>;
  return <section className="panel workspace-blocked" role="alert">
    <div className="panel-head"><h2>{status.state === 'locked' ? 'Workspace open in another tab' : 'The workspace stopped'}</h2></div>
    <div className="panel-body">
      {status.state === 'locked'
        ? <p>This workspace is open in another tab. Close that tab, then reload this page.</p>
        : <p>{status.detail}</p>}
      <Button onClick={() => window.location.reload()}>Reload</Button>
    </div>
  </section>;
}

function App() {
  const { page, id, section } = useNavigation();
  const workspace = useWorkspaceStatus();
  useEffect(() => {
    const sync = () => useNavigation.setState(currentRoute(), true);
    window.addEventListener('hashchange', sync);
    return () => window.removeEventListener('hashchange', sync);
  }, []);
  useEffect(() => { window.scrollTo(0, 0); }, [page, id]);
  const studio = page === 'calendar' || studioTypePages.some(item => item === page);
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
            data-section-active={item.page === 'accounts' && accountPages.some(account => account === page)
              || item.page === 'account-type' && studioTypePages.some(item => item === page) || undefined}>
            <item.icon size={17} aria-hidden="true" />{item.label}</a>)}
        </div>)}
      </nav>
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
        <WorkspaceGate status={workspace}>
          {accountPages.some(account => account === page) && <a href="#/accounts" className="back-link"><ArrowLeft size={15} /> All accounts</a>}
          {page === 'accounts' && <Accounts />}
          {page === 'configured-account' && id && <ConfiguredAccountDetail id={id} section={section} api={browserAccountApi} key={id} />}
          {page === 'configured-opening' && id && <OpenConfiguredAccount revision={id} api={browserAccountApi} key={id} />}
          {page === 'account-type' && <AccountTypeList api={browserAccountApi} />}
          {page === 'account-type-revision' && id && <AccountTypeRevision id={id} api={browserAccountApi} key={id} />}
          {page === 'account-type-edit' && <AccountTypeEditor base={id} api={browserAccountApi} key={id ?? 'new'} />}
          {page === 'account-type-rates' && id && <RateEditor revision={id} api={browserAccountApi} key={id} />}
          {page === 'calendar' && <CalendarStudio />}
        </WorkspaceGate>
      </main>
    </div>
    {import.meta.env.DEV && <RequestLogPanel />}
  </div>;
}

// Browsers that ran an earlier release still have its service worker. IndexedDB data is left alone.
void navigator.serviceWorker?.getRegistrations().then(registrations => Promise.all(registrations
  .filter(registration => [registration.active, registration.waiting, registration.installing]
    .some(worker => worker?.scriptURL.includes('account-api-worker')))
  .map(registration => registration.unregister()))).catch(() => undefined);

// End-to-end tests restore the seed data through the app's own transport. Never on GitHub Pages.
if (['localhost', '127.0.0.1', '[::1]'].includes(location.hostname)) {
  const post = (path: string, body?: unknown, headers?: Record<string, string>) => workerFetch(new Request(new URL(import.meta.env.BASE_URL + 'api/v1/' + path, location.origin), {
    method: 'POST', ...(body !== undefined && { headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) }),
  }));
  Object.assign(window, {
    __resetWorkspace: async () => (await post('workspace/reset')).status,
    // For requests no screen makes, such as publishing a presentation document.
    __postApi: async (path: string, body: unknown, headers?: Record<string, string>) => {
      const response = await post(path, body, headers);
      return { status: response.status, body: await response.json() as unknown };
    },
  });
}

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
