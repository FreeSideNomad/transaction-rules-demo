import { bindParam } from './lib/calendar-bindings';
import { formatMoney } from './lib/account-money';
import { nextInstalment } from './lib/instalments';
import { StrictMode, useEffect, useState, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import {
  ArrowLeft, ArrowRight, ArrowUpRight, CalendarDays, ChevronRight, FileSliders, HardDrive, Landmark, List, Search,
} from 'lucide-react';
import { create } from 'zustand';
import { ConfiguredAccountDetail, OpenConfiguredAccount, configuredAccountPath } from './components/configured-accounts';
import { Badge, Notice, PageTitle } from './components/page-chrome';
import { AccountTypeEditor } from './components/studio/account-type-editor';
import { CalendarList } from './components/studio/calendar-list';
import { CalendarRevision } from './components/studio/calendar-revision';
import { AccountTypeList } from './components/studio/account-type-list';
import { RevisionComparison } from './components/studio/revision-comparison';
import { RateEditor } from './components/studio/rate-editor';
import { AccountTypeRevision } from './components/studio/account-type-revision';
import { studioTypesPath } from './components/studio/studio-paths';
import { StudioPage } from './components/studio/studio-page';
import { PrimitivesDemo } from './components/studio/ui/primitives-demo';
import { parseStudioRoute, studioPaths, type StudioRoute } from './components/studio/studio-routes';
import { studioNext, syncStudioFlag } from './components/studio/studio-flag';
import { isOldStudioPath } from './components/studio/old-studio-paths';
import { Button } from './components/ui/button';
import { WorkspacePage } from './components/workspace-page';
import { leaveGuard } from './components/use-unsaved-guard';
import { browserAccountApi } from './account-browser-api';
import { TourProvider } from './components/tour/tour-provider';
import { TourOverlay } from './components/tour/tour-overlay';
import { TourList } from './components/tour/tour-list';
import { IntroHost, replayIntro } from './components/intro/intro-host';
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
  studio: { path: 'studio/account-types', label: 'Account types' },
  workspace: { path: 'workspace', label: 'Workspace' },
} as const;
type Page = keyof typeof pages;
type Route = { page: Page; id?: string; section?: 'terms' | 'compare' | 'schedule'; other?: string; studio?: StudioRoute; bind?: string };

function currentRoute(): Route {
  const hash = window.location.hash;
  const path = hash.split('?')[0].replace(/^#\/?/, '').replace(/\/$/, '');
  syncStudioFlag(new URLSearchParams(hash.split('?')[1] ?? ''));   // currentRoute applies ?studio= as a side effect
  const other = new URLSearchParams(hash.split('?')[1] ?? '').get('with') ?? undefined;
  const configured = /^accounts\/(detail|new)\/([a-z0-9-]+)(\/terms|\/compare|\/schedule)?$/i.exec(path);
  if (configured) {
    const section = configured[3] ? configured[3].slice(1) as 'terms' | 'compare' | 'schedule' : undefined;
    return { page: configured[1] === 'detail' ? 'configured-account' : 'configured-opening', id: configured[2], section, other: section === 'compare' ? other : undefined };
  }
  const demo = demoAccountIds.find(id => path === 'accounts/' + id || path === 'accounts/' + id + '/terms' || path === 'accounts/' + id + '/compare' || path === 'accounts/' + id + '/schedule');
  if (demo) {
    const section = path.endsWith('/terms') ? 'terms' : path.endsWith('/compare') ? 'compare' : path.endsWith('/schedule') ? 'schedule' : undefined;
    return { page: 'configured-account', id: demo, section, other: section === 'compare' ? other : undefined };
  }
  // With the switch off only the URLs the old Studio knew are Studio; the rest are unknown paths, as on main.
  const studio = studioNext() || isOldStudioPath(path) ? parseStudioRoute(path, new URLSearchParams(hash.split('?')[1] ?? '')) : undefined;
  if (studio) return { page: 'studio', studio, bind: studio.page === 'legacy-edit' ? bindParam(hash) : undefined };
  return { page: (Object.keys(pages) as Page[]).find(page => pages[page].path === path) ?? 'accounts' };
}

const useNavigation = create<Route>(() => currentRoute());
const accountPages = ['configured-account', 'configured-opening'] as const;
// What the breadcrumb calls each Studio page.
const studioLabels: Record<StudioRoute['page'], string> = {
  catalog: 'Account types', revision: 'Account type revision', draft: 'Draft', 'draft-compare': 'Compare draft',
  compare: 'Compare revisions', calendars: 'Calendars', calendar: 'Calendar revision',
  'legacy-edit': 'Edit Account Type', 'legacy-new': 'Edit Account Type', primitives: 'Studio primitives',
};
// What identifies a Studio page for scrolling to the top: as on main, the old routes are told apart by page and id (the
// right side of a comparison is not part of it); a section tab of a revision or draft is not, so switching tabs does not scroll.
function studioScrollKey(route: StudioRoute): string {
  switch (route.page) {
    case 'revision': case 'calendar': return route.page + '|' + route.revision;
    case 'draft': case 'draft-compare': return route.page + '|' + route.draft;
    case 'legacy-edit': return route.page + '|' + route.revision + '|' + route.section;
    case 'compare': return route.page + '|' + route.left;
    default: return route.page;
  }
}
const studioLabel = (route: StudioRoute) =>
  route.page === 'legacy-edit' && route.section === 'rates' ? 'Edit rates' : studioLabels[route.page];
const studioCalendarPages = ['calendars', 'calendar'] as const;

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
    // A live account leads with its next payment; a forecast run is not persisted, so a forecast account leads with its first.
    const summaryInstalment = display?.overview.summary_instalment;
    const instalment = summaryInstalment ? nextInstalment(account.snapshot) : undefined;
    return {
      path: configuredAccountPath(account.id), label: account.label, id: account.id.slice(0, 8),
      type: display?.account_type.label ?? 'Account',
      mode: modeLabels[account.snapshot.mode],
      amount: instalment ? formatMoney(instalment.amount, account.snapshot.currency)
        : position && formatMoney(position.amount, account.snapshot.currency, { precision: position.fullPrecision ? 'full' : 'standard' }),
      position: instalment ? summaryInstalment?.label : position && display && positionLabel(display, position.name),
      icon: Landmark,
    };
  });
  const filtered = records.filter(record => (!mode || mode === record.mode) &&
    (record.label + ' ' + record.id + ' ' + record.type).toLowerCase().includes(query.trim().toLowerCase()));
  return <>
    <PageTitle title="Accounts" description="Open an account to review postings, apply changes, or forecast payments.">
      <a className="back-link" href={studioTypesPath}>Choose an Account Type <ArrowRight size={16} /></a>
    </PageTitle>
    <Notice text={error} error />
    <TourList api={browserAccountApi} />
    <section className="panel accounts-panel">
      <div className="directory-toolbar">
        <label className="search-field"><Search size={17} aria-hidden="true" /><span className="sr-only">Search accounts</span>
          <input type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder="Search by account, product or ID" />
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

// Routes the new Studio has no screen for yet show the closest old one.
function StudioPageSwitch({ route, bind }: { route: StudioRoute; bind?: string }) {
  // Task 23 deletes the branch and the old switch below.
  if (studioNext()) {
    if (route.page === 'catalog' || route.page === 'draft' || route.page === 'revision' || route.page === 'legacy-edit' || route.page === 'legacy-new'
      || route.page === 'compare' || route.page === 'draft-compare' || route.page === 'calendars' || route.page === 'calendar') return <StudioPage route={route} api={browserAccountApi} bind={bind} />;
    if (route.page === 'primitives') return import.meta.env.DEV || import.meta.env.MODE === 'e2e' ? <PrimitivesDemo /> : <AccountTypeList api={browserAccountApi} />;
  }
  switch (route.page) {
    case 'primitives': case 'catalog': case 'draft': case 'draft-compare': return <AccountTypeList api={browserAccountApi} />;
    case 'revision': return <AccountTypeRevision id={route.revision} api={browserAccountApi} key={route.revision} />;
    case 'legacy-new': return <AccountTypeEditor api={browserAccountApi} key={'new' + (bind ?? '')} />;
    case 'legacy-edit': return route.section === 'rates'
      ? <RateEditor revision={route.revision} api={browserAccountApi} key={route.revision} />
      : <AccountTypeEditor base={route.revision} bind={bind} api={browserAccountApi} key={route.revision + (bind ?? '')} />;
    case 'compare': return <RevisionComparison left={route.left} right={route.right} api={browserAccountApi} key={route.left + route.right} />;
    case 'calendars': return <CalendarList api={browserAccountApi} />;
    case 'calendar': return <CalendarRevision id={route.revision} api={browserAccountApi} key={route.revision} />;
  }
}

function App() {
  const { page, id, section, other, studio: studioRoute, bind } = useNavigation();
  const workspace = useWorkspaceStatus();
  useEffect(() => {
    // A declined question about unsaved edits keeps the route, while the guard restores the URL.
    const sync = (event: HashChangeEvent) => {
      // The URL has moved on since this event: a later one follows for where it is now.
      if (new URL(event.newURL).hash !== window.location.hash) return;
      if (leaveGuard.allow()) useNavigation.setState(currentRoute(), true);
    };
    const popped = () => leaveGuard.popped();
    window.addEventListener('hashchange', sync);
    window.addEventListener('popstate', popped);
    return () => {
      window.removeEventListener('hashchange', sync);
      window.removeEventListener('popstate', popped);
    };
  }, []);
  const scrollKey = page + '|' + id + '|' + (studioRoute ? studioScrollKey(studioRoute) : '');
  useEffect(() => { window.scrollTo(0, 0); }, [scrollKey]);
  const studio = page === 'studio';
  const calendars = studioRoute !== undefined && studioCalendarPages.some(item => item === studioRoute.page);
  const navItems = [
    { label: 'Account workspace', links: [
      { key: 'accounts', href: '#/accounts', icon: List, label: 'All accounts',
        current: page === 'accounts', active: accountPages.some(account => account === page) },
      { key: 'workspace', href: '#/workspace', icon: HardDrive, label: 'Workspace', current: page === 'workspace', active: false },
    ] },
    { label: 'Product Studio', links: [
      { key: 'types', href: studioPaths.catalog, icon: FileSliders, label: 'Account types',
        current: studioRoute?.page === 'catalog', active: studio && !calendars },
      { key: 'calendars', href: studioPaths.calendars, icon: CalendarDays, label: 'Calendars',
        current: studioRoute?.page === 'calendars', active: calendars },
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
          {group.links.map(item => <a key={item.key} href={item.href}
            aria-current={item.current ? 'page' : undefined}
            data-section-active={item.active || undefined}>
            <item.icon size={17} aria-hidden="true" />{item.label}</a>)}
        </div>)}
      </nav>
      <div className="sidebar-footer"><span className="engine-dot" /> Engine 0.4.0</div>
    </aside>
    <div className="workspace">
      <header className="topbar">
        <nav aria-label="Breadcrumb">
          {page === 'accounts' ? <span aria-current="page">Accounts</span> : <>
            {studio ? <span>Product Studio</span> : <a href="#/accounts">Accounts</a>}
            <ChevronRight size={14} aria-hidden="true" /><span aria-current="page">{studioRoute ? studioLabel(studioRoute) : pages[page].label}</span>
          </>}
        </nav>
        <div className="topbar-links">
          <button type="button" className="source-link" onClick={replayIntro}>Intro</button>
          <a className="source-link" href="#/accounts" onClick={() => {
            // The hash change renders the Accounts page first when it is not already showing.
            requestAnimationFrame(() => document.getElementById('guided-tour')?.scrollIntoView());
          }}>Tour</a>
          <a className="source-link" href="https://github.com/FreeSideNomad/transaction-rules-demo" target="_blank" rel="noreferrer">Source <ArrowUpRight size={15} /></a>
        </div>
      </header>
      <main id="workspace-content" tabIndex={-1}>
        <WorkspaceGate status={workspace}>
          {accountPages.some(account => account === page) && <a href="#/accounts" className="back-link"><ArrowLeft size={15} /> All accounts</a>}
          {page === 'accounts' && <Accounts />}
          {page === 'configured-account' && id && <ConfiguredAccountDetail id={id} section={section} other={other} api={browserAccountApi} key={id} />}
          {page === 'configured-opening' && id && <OpenConfiguredAccount revision={id} api={browserAccountApi} key={id} />}
          {studioRoute && <StudioPageSwitch route={studioRoute} bind={bind} />}
          {page === 'workspace' && <WorkspacePage api={browserAccountApi} />}
        </WorkspaceGate>
      </main>
    </div>
    <TourOverlay />
    <IntroHost api={browserAccountApi} />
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
    // Reads a resource, for tests that check what the store holds.
    __getApi: async (path: string) => {
      const response = await workerFetch(new Request(new URL(import.meta.env.BASE_URL + 'api/v1/' + path, location.origin)));
      return { status: response.status, body: await response.json() as unknown };
    },
    // For requests no screen makes, such as publishing a presentation document.
    __postApi: async (path: string, body: unknown, headers?: Record<string, string>) => {
      const response = await post(path, body, headers);
      return { status: response.status, body: await response.json() as unknown };
    },
  });
}

createRoot(document.getElementById('root')!).render(<StrictMode>
  <TourProvider api={browserAccountApi}><App /></TourProvider>
</StrictMode>);
