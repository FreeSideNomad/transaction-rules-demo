import { useCallback, useEffect, useMemo, useRef, useState, type ComponentType } from 'react';
import { ChevronRight } from 'lucide-react';
import { AccountHttpError, type AccountApi, type Diagnostic, type PublishedAccountType } from '../../account-api';
import { asConfiguration, type Configuration } from '../../lib/configuration-doc';
import { withoutCalendars } from '../../lib/configuration-calendars';
import { engineNamesOf, type Presentation } from '../../lib/presentation-doc';
import { latestOf } from '../../lib/revisions';
import { splitDiagnostics } from '../../lib/presentation-diagnostics';
import { toRateTables, typedRateDiagnostics } from '../../lib/rate-tables';
import { duplicateNameProblem } from '../../lib/studio-drafts';
import { countBySection, type SectionId } from '../../lib/studio-diagnostics';
import { Notice } from '../page-chrome';
import { Button } from '../ui/button';
import { DiagnosticsContext, ProblemPopover, SectionCard, StickyActionBar, StudioNav } from './ui';
import { draftStore } from './drafts-context';
import { useCalendarRevisions } from './hooks/use-calendar-revisions';
import { useDraft, type DraftState } from './hooks/use-draft';
import { OverviewSection } from './sections/overview';
import { RatesSection } from './sections/rates';
import { InstalmentSection } from './sections/instalment';
import { OpeningSection } from './sections/opening';
import { ScreenSection } from './sections/screen';
import { JsonSection } from './sections/json';
import { RulesSection } from './sections/rules';
import { SchedulesSection } from './sections/schedules';
import type { SectionProps } from './sections/types';
import { studioPaths } from './studio-routes';
import { NotLatest, RevisionActions, RevisionHistory } from './revision-parts';
import { publishBlocked } from './publish-gate';
import { draftSession } from './draft-session';
import { KeepAsNewDialog, PublishDialog, type AutoPublish } from './publish-dialog';
import { configuredOpeningPath } from '../configured-accounts';
import { settled, studioDrivers, useDriver } from './tour-drivers';

type Mode = { kind: 'draft'; id: string } | { kind: 'revision'; revision: string; published?: boolean };

// Each later task replaces one entry.
const SECTION_BODIES: Partial<Record<SectionId, ComponentType<SectionProps>>> = { overview: OverviewSection, instalment: InstalmentSection, rates: RatesSection, rules: RulesSection, schedules: SchedulesSection, opening: OpeningSection, screen: ScreenSection, json: JsonSection };

function Header({ label, lineage, chip, crumb, actions }: { label: string; lineage: string; chip: string; crumb: string; actions?: React.ReactNode }) {
  return <header className="studio-header">
    <nav className="studio-crumbs" aria-label="Account type path">
      <a href={studioPaths.catalog}>Account types</a><ChevronRight size={14} aria-hidden="true" /><span>{crumb}</span>
    </nav>
    <div className="studio-title"><h1>{label}</h1><span className="badge">{chip}</span></div>
    {lineage && <p className="mono studio-lineage">{lineage}</p>}
    {actions}
  </header>;
}

function Layout({ current, href, counts, header, banner, aside, children, bar }: {
  current: SectionId; href: (s: SectionId) => string; counts: Partial<Record<SectionId, number>>;
  header: React.ReactNode; banner?: React.ReactNode; aside?: React.ReactNode; children: React.ReactNode; bar?: React.ReactNode;
}) {
  // Opening a section is following its link in the nav.
  const shown = useRef(current);
  shown.current = current;
  useDriver('openSection', async section => {
    if (shown.current === section) return;
    window.location.hash = href(section);
    try { await settled(() => shown.current === section); }
    catch { throw new Error(`openSection: the ${section} section did not open.`); }
  });
  return <div className="studio-workspace">
    {header}{banner}
    <div className="studio-layout">
      <aside className="studio-side"><StudioNav current={current} href={href} counts={counts} />{aside}</aside>
      <div className="studio-section">{children}</div>
    </div>
    {bar}
  </div>;
}

function Body({ section, props }: { section: SectionId; props: SectionProps }) {
  const Section = SECTION_BODIES[section];
  return Section ? <Section {...props} /> : <SectionCard title="Coming next" summary="This section arrives in a later step." />;
}

function DraftBar({ api, state, id, base, latest, problems, hasClientProblems, open, setOpen }:
  { api: AccountApi; state: DraftState; id: string; base?: PublishedAccountType; latest?: PublishedAccountType; problems: Diagnostic[]; hasClientProblems: boolean;
    open: boolean; setOpen: (open: boolean) => void }) {
  const { draft, validation, saved, saveFailed, retrySave, validateNow } = state;
  const invalid = validation.state === 'invalid' || hasClientProblems;
  const [publishing, setPublishing] = useState(false);
  // Why Publish waits, for the button's title; the dialog and the tour ask the same question.
  const blocked = state.publishing ? 'Publishing…' : publishBlocked(state, base, hasClientProblems);
  useEffect(() => { if (!invalid) setOpen(false); }, [invalid]);
  // Pressing Publish… for the tour: it waits for the button to be enabled, never around it, and resolves with the new revision.
  const gate = useRef(blocked);
  gate.current = blocked;
  const [auto, setAuto] = useState<AutoPublish>();
  useDriver('publish', async note => {
    try { await settled(() => gate.current === undefined); }
    catch { throw new Error('publish: Publish stayed disabled. ' + (gate.current ?? '')); }
    // The dialog reports success or the reason it stopped; if it reports nothing, the driver gives up and closes it.
    const revision = await new Promise<string>((resolve, reject) => {
      const timer = setTimeout(() => { reject(new Error('publish: the dialog did not finish within 30 s.')); setPublishing(false); setAuto(undefined); }, 30_000);
      setAuto({ note, resolve: id => { clearTimeout(timer); resolve(id); }, reject: failure => { clearTimeout(timer); reject(failure); } });
      setPublishing(true);
    });
    await settled(() => window.location.hash.startsWith(studioPaths.revision(revision)));
    return revision;
  });
  // Compare reads the saved draft: save a pending edit first, and stay here (the bar then says it couldn't save) if that fails.
  const saveBeforeLeaving = (event: React.MouseEvent) => { if (!retrySave()) event.preventDefault(); };
  const stale = base && latest && latest.number > base.number ? latest : undefined;
  const discard = () => {
    if (!confirm('Discard this draft? Its changes are removed from this browser.')) return;
    draftStore.remove(id);
    window.location.hash = studioPaths.catalog;
  };
  const status = <>
    {saveFailed
      ? <span role="alert">Couldn't save <Button type="button" variant="outline" size="sm" onClick={() => void retrySave()}>Retry</Button></span>
      : <span>{saved ? 'Saved' : 'Saving…'}</span>}
    <span aria-hidden="true"> · </span>
    <span data-tour="studio:draft-state">
      {!invalid && validation.state === 'valid' && 'Valid'}
      {!invalid && (validation.state === 'running' || validation.state === 'idle') && 'Checking…'}
      {invalid && <ProblemPopover diagnostics={problems}
        href={section => studioPaths.draft(id, section)} open={open} onOpenChange={setOpen} />}
      {!invalid && validation.state === 'unreachable' && <>Couldn't validate <Button type="button" variant="outline" size="sm" onClick={() => void validateNow()}>Retry</Button></>}
    </span>
    {state.baseFailed && !base && <><span aria-hidden="true"> · </span>
      <span role="alert">Couldn't load the base revision <Button type="button" variant="outline" size="sm" onClick={state.retryBase}>Retry</Button></span></>}
    {stale && <a className="badge studio-warn" href={studioPaths.draftCompare(id, stale.product_revision)} onClick={saveBeforeLeaving}>Revision {stale.number} is now the latest</a>}
  </>;
  return <StickyActionBar status={status}>
    <Button type="button" variant="outline" data-tour="studio:discard" disabled={state.publishing} onClick={discard}>Discard draft</Button>
    <Button type="button" variant="outline" data-tour="studio:validate"
      onClick={() => { void validateNow().then(() => setOpen(true)); }}>Validate</Button>
    {draft?.origin === 'new'
      ? <Button type="button" variant="outline" data-tour="studio:compare" disabled title="Publish once to compare">Compare</Button>
      : <Button asChild variant="outline"><a data-tour="studio:compare" href={studioPaths.draftCompare(id)}
        title={saveFailed ? "The draft couldn't be saved, so it can't be compared yet. Retry the save first." : undefined}
        onClick={saveBeforeLeaving}>Compare</a></Button>}
    {/* A disabled button cannot take focus, so its reason is also in the page, where a screen reader and the eye find it. */}
    {blocked && <span id={`publish-reason-${id}`} className="studio-publish-reason">{blocked}</span>}
    <Button type="button" data-tour="studio:publish" disabled={!!blocked} title={blocked} aria-describedby={blocked ? `publish-reason-${id}` : undefined}
      onClick={() => setPublishing(true)}>Publish…</Button>
    <PublishDialog api={api} state={state} latest={latest} blocked={blocked} open={publishing} onOpenChange={next => { setPublishing(next); if (!next) { auto?.reject(new Error('publish: the dialog was closed before the publish finished.')); setAuto(undefined); } }} auto={auto} />
  </StickyActionBar>;
}

function DraftWorkspace({ api, id, section }: { api: AccountApi; id: string; section: SectionId }) {
  const state = useDraft(api, id);
  const { draft, base, validation } = state;
  const [latest, setLatest] = useState<PublishedAccountType>();
  const [problemsOpen, setProblemsOpen] = useState(false);
  const [keeping, setKeeping] = useState(false);
  // The publish that finishes redirects only while a workspace is still on its draft.
  useEffect(() => draftSession.mount(id), [id]);
  const lineage = base?.lineage;
  useEffect(() => {
    if (draft?.origin !== 'edit' || !lineage) return;
    let active = true;
    api.listTypes(lineage).then(list => { if (active && list.length) setLatest(latestOf(list)); }, () => undefined);
    return () => { active = false; };
  }, [api, draft?.origin, lineage]);

  // Problems a section found by itself (typed rate rows, say) count and show like the engine's.
  const [own, setOwn] = useState<Record<string, Diagnostic[]>>({});
  const report = useCallback((source: string, list: Diagnostic[]) => setOwn(previous => {
    if (JSON.stringify(previous[source] ?? []) === JSON.stringify(list)) return previous;
    return { ...previous, [source]: list };
  }), []);
  // Rate rows typed but not sound yet live in the draft, so they count whichever section is open.
  const typedRates = draft?.typed_rates;
  const pendingJson = draft?.json_pending;
  // A new or copied draft names a new lineage: a name that is not usable, or that a published type has, is a problem the bar knows about.
  const naming = !!draft && draft.origin !== 'edit';
  const [lineages, setLineages] = useState<string[]>();
  useEffect(() => {
    if (!naming) return;
    let active = true;
    api.listTypes().then(list => { if (active) setLineages(list.map(type => type.lineage)); }, () => undefined);
    return () => { active = false; };
  }, [api, naming]);
  const nameProblem = naming && lineages && draft ? duplicateNameProblem(draft.configuration.name, lineages) : undefined;
  const ownList = useMemo(() => [
    ...(nameProblem ? [{ path: '/configuration/name', code: 'name_unusable', message: nameProblem }] : []),
    ...(typedRates && draft ? typedRateDiagnostics(toRateTables(draft.configuration.rates), typedRates) : []),
    // JSON typed in an advanced editor and not applied yet is not in the draft, whichever section is open.
    ...(['configuration', 'presentation'] as const).filter(kind => pendingJson?.[kind] !== undefined).map(kind => ({
      path: '/' + kind, code: 'json_unapplied', message: 'The ' + kind + ' JSON text is not applied yet. Apply or revert it.' })),
    ...Object.values(own).flat(),
  ], [own, typedRates, pendingJson, draft?.configuration.rates, nameProblem]);
  // One list for the nav counts, the bar and the popover. Engine pointers become absolute so the code no longer matters.
  const merged = useMemo(() => [
    ...validation.diagnostics.map(d => validation.code === 'presentation_invalid' && !(d.path === '/presentation' || d.path.startsWith('/presentation/'))
      ? { ...d, path: '/presentation' + d.path } : d),
    ...ownList,
  ], [validation.diagnostics, validation.code, ownList]);
  const counts = useMemo(() => countBySection(merged), [merged]);
  /** True while a section holds values the engine has not seen because they are not sound yet; Publish must wait for it. */
  const hasClientProblems = ownList.length > 0;
  useEffect(() => {
    draftSession.setUnfinished(id, hasClientProblems);
    return () => draftSession.setUnfinished(id, false);
  }, [id, hasClientProblems]);

  // Diagnostics reach the fields with presentation pointers relative to the document and configuration ones prefixed.
  const diagnostics = useMemo(() => {
    const split = splitDiagnostics(validation.code, validation.diagnostics);
    return [...split.presentation, ...split.configuration, ...split.other, ...ownList];
  }, [validation.code, validation.diagnostics, ownList]);
  // The Validate button's path: validate now, then show the problems. Resolves once the result has been drawn.
  const checked = useRef({ validation, hasClientProblems, renders: 0 });
  checked.current = { validation, hasClientProblems, renders: checked.current.renders + 1 };
  useDriver('validate', async () => {
    const mark = checked.current.renders;
    await state.validateNow();
    try { await settled(() => checked.current.renders > mark && !['idle', 'running'].includes(checked.current.validation.state)); }
    catch { throw new Error('validate: the draft was not validated.'); }
    setProblemsOpen(true);
    const { validation: result, hasClientProblems: unfinished } = checked.current;
    if (result.state === 'unreachable') throw new Error("validate: the draft couldn't be validated.");
    return result.state === 'valid' && !unfinished ? 'valid' : 'invalid';
  });
  // Compare is a page of its own: from here, open it as the Compare link does, then hand over to the handler it registers.
  const here = useRef(true);
  useEffect(() => { here.current = true; return () => { here.current = false; }; }, []);
  useDriver('compare', async (form, through) => {
    if (!state.retrySave()) throw new Error("compare: the draft couldn't be saved, so it stays here.");
    window.location.hash = studioPaths.draftCompare(id);
    try { await settled(() => !here.current); }
    catch { throw new Error('compare: the Compare page did not open (a draft needs a published revision to compare with).'); }
    await studioDrivers.compare(form, through);
  });
  if (!draft) return null;
  const props: SectionProps = {
    configuration: draft.configuration, presentation: draft.presentation, names: validation.names, readOnly: state.publishing, api,
    edit: change => state.update(d => {
      const next = change(d.configuration, d.presentation);
      return { ...d, configuration: next.configuration, presentation: 'presentation' in next ? next.presentation : d.presentation };
    }),
    // A draft that does not describe has no form to show, whatever it described last.
    display: validation.state === 'invalid' || hasClientProblems ? undefined : validation.display,
    previewState: validation.state === 'invalid' || hasClientProblems ? 'invalid' : validation.state === 'unreachable' ? 'unreachable' : 'checking',
    showProblems: () => setProblemsOpen(true),
    draft, updateDraft: state.update, calendars: state.calendars, report,
  };
  const label = draft.presentation?.account_type?.label || draft.configuration.name || (draft.origin === 'new' ? 'New Account Type' : 'Untitled Account Type');
  const chip = draft.origin === 'edit' ? (base ? `Draft of revision ${base.number}` : 'Draft')
    : draft.origin === 'duplicate' ? (base ? `Copy of ${base.presentation?.account_type?.label || base.lineage} revision ${base.number}` : 'Copy of an Account Type') : 'New Account Type';
  const gone = state.lost && <p role="alert" className="notice error studio-banner">This draft was published or removed in another tab, so your latest change was not saved.</p>;
  const banner = state.publishing ? <p role="status" className="notice studio-banner">Publishing… This draft cannot be changed until the publish has finished.</p>
    : gone || state.baseMissing && <div role="alert" className="notice error studio-banner">
    <span>The revision this draft started from no longer exists.</span>
    <Button type="button" variant="outline" size="sm" onClick={() => setKeeping(true)}>Keep as a new Account Type</Button>
    <Button type="button" variant="outline" size="sm" onClick={() => { draftStore.remove(id); window.location.hash = studioPaths.catalog; }}>Discard</Button>
  </div>;
  return <DiagnosticsContext.Provider value={diagnostics}>
    <Layout current={section} href={s => studioPaths.draft(id, s)} counts={counts} banner={banner}
      header={<Header label={label} lineage={draft.configuration.name} chip={chip} crumb={draft.origin === 'new' ? 'New' : 'Draft'} />}
      bar={<DraftBar api={api} state={state} id={id} base={base} latest={latest} problems={merged} hasClientProblems={hasClientProblems}
        open={problemsOpen} setOpen={setProblemsOpen} />}>
      <Body section={section} props={props} />
    </Layout>
    {keeping && <KeepAsNewDialog api={api} draft={draft} onClose={() => setKeeping(false)}
      onKeep={name => { state.replace(d => ({ ...d, origin: 'new', base_revision: undefined, configuration: { ...d.configuration, name } })); setKeeping(false); }} />}
  </DiagnosticsContext.Provider>;
}

function RevisionWorkspace({ api, revision, section, published }: { api: AccountApi; revision: string; section: SectionId; published?: boolean }) {
  const [found, setFound] = useState<PublishedAccountType>();
  const [history, setHistory] = useState<PublishedAccountType[]>([]);
  const [failure, setFailure] = useState('');
  useEffect(() => {
    let active = true;
    setFound(undefined); setHistory([]); setFailure('');
    api.getType(revision).then(async type => {
      const lineage = await api.listTypes(type.lineage).catch(() => [type]);
      if (active) { setFound(type); setHistory(lineage.length ? lineage : [type]); }
    },
      error => { if (active) setFailure(error instanceof AccountHttpError && error.status === 404 ? 'This revision is not in this workspace.' : 'The revision could not be opened.'); });
    return () => { active = false; };
  }, [api, revision]);
  const opened = useRef<string | undefined>(undefined);
  opened.current = found?.product_revision;
  // The calendars the revision is bound to, so its schedules preview with them.
  const bound = useMemo(() => (found?.calendars ?? []).map(c => ({ name: c.name, revision: c.revision })), [found]);
  const { revisions: calendars } = useCalendarRevisions(api, bound.map(c => c.revision));
  // The Open account button's link.
  useDriver('openAccount', async () => {
    try { await settled(() => opened.current !== undefined); }
    catch { throw new Error('openAccount: the revision is not open.'); }
    const target = configuredOpeningPath(opened.current!);
    window.location.hash = target;
    await settled(() => window.location.hash === target);
  });
  if (failure) return <Notice text={failure} error />;
  if (!found) return <p role="status">Loading…</p>;
  const configuration: Configuration = asConfiguration(withoutCalendars(found.configuration, true));
  const presentation = (found.presentation ?? undefined) as Presentation | undefined;
  const props: SectionProps = {
    configuration, presentation, names: engineNamesOf(found.descriptor, found.display), readOnly: true, api,
    edit: () => undefined, calendars, bindings: bound, display: found.display, revision, fullConfiguration: asConfiguration(found.configuration),
  };
  const latest = latestOf(history);
  return <Layout current={section} href={s => studioPaths.revision(revision, s)} counts={{}}
    banner={<>
      {published && <Notice text="Published. Open an account on this revision to try it." />}
      {latest.product_revision !== found.product_revision && <NotLatest latest={latest} />}
    </>}
    aside={<RevisionHistory found={found} history={history} />}
    header={<Header label={presentation?.account_type?.label || found.lineage} lineage={found.lineage} chip={`Revision ${found.number}`} crumb="Revision"
      actions={<RevisionActions api={api} found={found} history={history} emphasiseOpen={published} />} />}>
    <Body section={section} props={props} />
  </Layout>;
}

export function Workspace({ api, mode, section }: { api: AccountApi; mode: Mode; section: SectionId }) {
  return mode.kind === 'draft'
    ? <DraftWorkspace api={api} id={mode.id} section={section} key={mode.id} />
    : <RevisionWorkspace api={api} revision={mode.revision} section={section} published={mode.published} key={mode.revision} />;
}
