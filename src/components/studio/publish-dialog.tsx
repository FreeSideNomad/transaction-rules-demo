import { useEffect, useRef, useState } from 'react';
import type { AccountApi, Diagnostic, PublishedAccountType } from '../../account-api';
import { latestOf } from '../../lib/revisions';
import { suggestedNote } from '../../lib/studio-assemble';
import { switchRevision } from '../../lib/studio-calendar-edits';
import { SECTIONS, groupBySection, type SectionId } from '../../lib/studio-diagnostics';
import { duplicateNameProblem, lineageOf, type Draft } from '../../lib/studio-drafts';
import { publishDraft, reconcilePublish, type PublishOutcome } from '../../lib/studio-publish';
import { requestFailure } from '../../lib/request-failure';
import { Button } from '../ui/button';
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../ui/dialog';
import { draftStore } from './drafts-context';
import { draftSession } from './draft-session';
import type { DraftState } from './hooks/use-draft';
import { confirmWaiting, type NameCheck } from './publish-gate';
import { studioPaths } from './studio-routes';
import { settled, useDriver } from './tour-drivers';

declare global { interface Window { /** For the e2e suite only: a publish waits for this promise before it runs, so a test can act while it is in flight. */ __studioPublishHold?: Promise<void> } }

const NOTE_LIMIT = 200;
// Enter in a text input never submits: these dialogs are not forms.
const noEnter = (event: React.KeyboardEvent) => { if (event.key === 'Enter') event.preventDefault(); };

/** A publish the tour asked for: runs as soon as the dialog is ready, with the note it gave, and reports the outcome. */
export type AutoPublish = { note?: string; resolve(revision: string): void; reject(failure: Error): void };

type Problem =
  | { kind: 'calendar'; name: string }
  | { kind: 'type'; latest?: PublishedAccountType }
  | { kind: 'failed'; message: string; diagnostics: Diagnostic[]; code?: string }
  | { kind: 'unexpected'; message: string };

/** The problems the engine reported on publish, grouped by section, each group linking to where it is fixed. */
export function PublishDiagnostics({ diagnostics, code, href, onNavigate }: {
  diagnostics: Diagnostic[]; code?: string; href: (section: SectionId) => string; onNavigate?: () => void;
}) {
  const grouped = groupBySection(diagnostics, code);
  if (!diagnostics.length) return null;
  return <ul>
    {SECTIONS.filter(section => grouped[section.id]?.length).map(section => <li key={section.id}>
      <a href={href(section.id)} onClick={onNavigate}>{section.label}</a>
      <ul>{grouped[section.id]!.map((item, index) => <li key={index}>{item.message}</li>)}</ul>
    </li>)}
  </ul>;
}

function PublishForm({ api, state, latest, blocked, onOpenChange, onBusy, auto }: {
  api: AccountApi; state: DraftState; latest?: PublishedAccountType; blocked?: string; onOpenChange: (open: boolean) => void; onBusy: (busy: boolean) => void;
  auto?: AutoPublish;
}) {
  const { draft, base } = state;
  const [note, setNote] = useState(() => (draft ? suggestedNote(draft, base) : '').slice(0, NOTE_LIMIT));
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<Problem>();
  const navigating = useRef(false);
  // The dialog outlives nothing: once it is unmounted the workspace it came from is gone, and a publish that finishes then must not move the page.
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  // A new Account Type's name may have been taken since the draft was made: it must be checked, and the check must have succeeded.
  const [taken, setTaken] = useState<string>();
  const publishesNew = draft?.origin !== 'edit';
  const lineageName = draft?.configuration.name ?? '';
  const [nameState, setNameState] = useState<NameCheck>(publishesNew ? 'checking' : 'ok');
  const [recheck, setRecheck] = useState(0);
  useEffect(() => {
    if (!publishesNew) { setNameState('ok'); setTaken(undefined); return; }
    let active = true;
    setNameState('checking');
    api.listTypes().then(list => {
      if (active) { setTaken(duplicateNameProblem(lineageName, list.map(item => item.lineage))); setNameState('ok'); }
    }, () => { if (active) { setTaken(undefined); setNameState('failed'); } });
    return () => { active = false; };
  }, [api, publishesNew, lineageName, recheck]);
  // Why Publish waits here: what the bar waits for, and the name check.
  const waiting = confirmWaiting(blocked, nameState);
  // The tour presses Publish once the dialog is ready, as a user would; the dialog's outcome is reported back to it.
  const run = useRef<() => void>(undefined);
  const started = useRef(false);
  const reported = useRef(false);
  useEffect(() => {
    if (!auto || started.current || busy || waiting && nameState !== 'failed' && !taken) return;
    started.current = true;
    if (!draft) return report({ failure: 'there is no draft to publish.' });
    if (nameState === 'failed') return report({ failure: "the name couldn't be checked." });
    if (taken) return report({ failure: taken });
    if (auto.note !== undefined) setNote(auto.note.slice(0, NOTE_LIMIT));
    run.current?.();
  }, [auto, busy, waiting, nameState, taken, draft]);
  const report = (result: { revision: string } | { failure: string }) => {
    if (!auto || reported.current) return;
    reported.current = true;
    if ('revision' in result) auto.resolve(result.revision); else auto.reject(new Error('publish: ' + result.failure));
  };
  if (!draft) return null;
  const label = draft.presentation?.account_type?.label || draft.configuration.name;
  const edits = Object.keys(draft.calendar_edits);
  const editing = draft.origin === 'edit' && !!base;
  const next = ((latest ?? base)?.number ?? 0) + 1;

  const setWorking = (value: boolean) => { setBusy(value); onBusy(value); };
  /** Applies the finished publish to the stored draft, which nothing could change meanwhile (the draft is locked). */
  const settle = async (outcome: PublishOutcome) => {
    const id = draft.id;
    const result = reconcilePublish(draftStore.get(id), outcome);
    if (result.action === 'keep') {
      // Calendar revisions that did publish are recorded in the draft, so a retry does not publish them twice.
      try { draftStore.save(result.draft); } catch { /* the draft stays as it was stored */ }
    } else if (result.action === 'remove') draftStore.remove(id);
    // Workspaces on the draft take what the store holds now.
    draftSession.end(id);
    if (outcome.kind === 'published') {
      // Move the page only if a workspace on this draft is still showing: the person may have gone elsewhere.
      if (draftSession.isMounted(id) && window.location.hash.startsWith(studioPaths.draft(id))) {
        if (mounted.current) navigating.current = true;   // Stay busy: a second click must not publish again before the page moves on.
        window.location.hash = studioPaths.revision(outcome.revision) + '?published=1';
      }
      report({ revision: outcome.revision });
      return;
    }
    if (outcome.kind === 'calendar_conflict') { setProblem({ kind: 'calendar', name: outcome.name }); report({ failure: `calendar ${outcome.name} changed since the draft started.` }); }
    else if (outcome.kind === 'type_conflict') {
      report({ failure: 'another revision of this Account Type was published first.' });
      const found = outcome.latest ? await api.getType(outcome.latest).catch(() => undefined) : undefined;
      setProblem({ kind: 'type', latest: found });
    } else { setProblem({ kind: 'failed', message: outcome.message, diagnostics: outcome.diagnostics, code: outcome.code }); report({ failure: outcome.message }); }
  };
  const publish = async (text = note) => {
    if (waiting || taken) return;
    setWorking(true); setProblem(undefined);
    let locked = false;
    try {
      // What is published is what is saved now; from here until the outcome no workspace can change the draft.
      if (!state.retrySave()) throw new Error("The draft couldn't be saved, so it can't be published. Retry the save first.");
      if (!draftStore.get(draft.id)) throw new Error('This draft is no longer in this browser.');
      if (!draftSession.begin(draft.id)) throw new Error('This draft is being published already.');
      locked = true;
      const hold = (import.meta.env.MODE === 'e2e' || import.meta.env.DEV) ? window.__studioPublishHold : undefined;
      if (hold) await hold;
      const outcome = await publishDraft(api, draft, state.calendars, text);
      await settle(outcome);
    }
    catch (failure) { setProblem({ kind: 'unexpected', message: requestFailure(failure) }); report({ failure: requestFailure(failure) }); }
    finally {
      // Whatever happened, the draft is not locked any more (ending twice is harmless).
      if (locked) draftSession.end(draft.id);
      if (!navigating.current) setWorking(false);
    }
  };
  run.current = () => void publish((auto?.note ?? note).slice(0, NOTE_LIMIT));

  const reloadCalendar = async (name: string) => {
    if (!confirm(`Reload ${name} from its latest revision? The changes made to it in this draft are discarded.`)) return;
    setWorking(true);
    try {
      const found = latestOf(await api.listCalendars(name));
      state.replace(d => switchRevision(d, name, found.revision));
      setProblem(undefined);
    } catch (failure) { setProblem({ kind: 'unexpected', message: requestFailure(failure) }); }
    finally { setWorking(false); }
  };
  const rebase = (revision: string) => { state.replace(d => ({ ...d, base_revision: revision })); onOpenChange(false); };

  return <>
    <DialogHeader>
      <DialogTitle>{editing ? `Publish revision ${next} of ${label}` : `Publish ${label}`}</DialogTitle>
      <DialogDescription id="publish-help">
        {editing ? `Accounts already open stay on revision ${base!.number}.` : 'This publishes a new Account Type, starting at revision 1.'}
      </DialogDescription>
    </DialogHeader>
    <DialogBody>
      <p className="studio-field-label">This creates</p>
      <ul>
        {edits.map(name => <li key={name}>A new revision of the calendar {name}</li>)}
        <li>{editing ? `Revision ${next} of ${label}` : `${label}, revision 1`}</li>
      </ul>
      <label className="studio-field"><span className="studio-field-label">Note</span>
        <input data-tour="studio:publish-note" value={note} maxLength={NOTE_LIMIT} onChange={event => setNote(event.target.value)} onKeyDown={noEnter} disabled={busy} />
      </label>
      {taken && <div role="alert" className="notice error"><span>{taken} Rename the Account Type in the overview before publishing.</span></div>}
      {nameState === 'failed' && <div role="alert" className="notice error">
        <span>The names that exist couldn't be loaded, so the name can't be checked.</span>
        <Button type="button" variant="outline" size="sm" onClick={() => setRecheck(n => n + 1)}>Retry</Button>
      </div>}
      {problem?.kind === 'calendar' && <div role="alert" className="notice error">
        <span>{`Calendar ${problem.name} changed since you started.`}</span>
        <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => void reloadCalendar(problem.name)}>{`Reload ${problem.name} from its latest revision`}</Button>
      </div>}
      {problem?.kind === 'type' && <div role="alert" className="notice error">
        {problem.latest ? <>
          <span>{`Revision ${problem.latest.number} is now the latest. Compare it with your draft first. Rebasing keeps your draft as it is, so publishing it replaces what revision ${problem.latest.number} says with your draft's content.`}</span>
          <Button asChild variant="outline" size="sm"><a href={studioPaths.draftCompare(draft.id, problem.latest.product_revision)}>{`Compare with revision ${problem.latest.number}`}</a></Button>
          <Button type="button" variant="outline" size="sm" onClick={() => rebase(problem.latest!.product_revision)}>{`Rebase draft on revision ${problem.latest.number}`}</Button>
        </> : <span>Another revision of this Account Type was published first.</span>}
      </div>}
      {problem?.kind === 'failed' && <div role="alert" className="notice error">
        <span>{problem.message}</span>
        <PublishDiagnostics diagnostics={problem.diagnostics} code={problem.code} href={section => studioPaths.draft(draft.id, section)} onNavigate={() => onOpenChange(false)} />
      </div>}
      {problem?.kind === 'unexpected' && <div role="alert" className="notice error"><span>{problem.message}</span></div>}
    </DialogBody>
    <DialogFooter>
      <Button type="button" variant="outline" disabled={busy} onClick={() => onOpenChange(false)}>Cancel</Button>
      <Button type="button" data-tour="studio:publish-confirm" disabled={busy || !!taken || !!waiting} title={waiting} onClick={() => void publish()}>{busy ? 'Publishing…' : 'Publish'}</Button>
    </DialogFooter>
  </>;
}

/** Shows what a publish will create, asks for the note and runs it, with recovery for the conflicts it can meet. */
export function PublishDialog({ api, state, open, onOpenChange, latest, blocked, auto }: {
  api: AccountApi; state: DraftState; blocked?: string; open: boolean; onOpenChange: (open: boolean) => void; latest?: PublishedAccountType; auto?: AutoPublish;
}) {
  const [busy, setBusy] = useState(false);
  return <Dialog open={open} onOpenChange={next => { if (!busy) onOpenChange(next); }}>
    <DialogContent aria-describedby="publish-help">
      {open && <PublishForm api={api} state={state} latest={latest} blocked={blocked} onOpenChange={onOpenChange} onBusy={setBusy} auto={auto} />}
    </DialogContent>
  </Dialog>;
}

/** A draft whose base revision is gone can only go on as a new Account Type, which needs a name no lineage has. */
export function KeepAsNewDialog({ api, draft, onKeep, onClose }: {
  api: AccountApi; draft: Draft; onKeep: (name: string) => void; onClose: () => void;
}) {
  const [name, setName] = useState('');
  const [tried, setTried] = useState(false);
  const [lineages, setLineages] = useState<string[]>();
  const [failure, setFailure] = useState('');
  // The names in use: published lineages, and the lineages other drafts will publish.
  useEffect(() => {
    let active = true;
    api.listTypes().then(list => {
      if (active) setLineages([...list.map(item => item.lineage), ...draftStore.list().filter(d => d.id !== draft.id && d.origin !== 'edit').map(lineageOf).filter(Boolean)]);
    }, () => { if (active) setFailure('The existing Account Types could not be listed.'); });
    return () => { active = false; };
  }, [api, draft.id]);
  const problem = lineages && duplicateNameProblem(name, lineages);
  const keep = () => { setTried(true); if (lineages && !problem) onKeep(name); };
  return <Dialog open onOpenChange={open => { if (!open) onClose(); }}>
    <DialogContent aria-describedby="keep-help">
      <DialogHeader>
        <DialogTitle>Name the new Account Type</DialogTitle>
        <DialogDescription id="keep-help">The draft keeps its content and is published as a new Account Type, starting at revision 1.</DialogDescription>
      </DialogHeader>
      <DialogBody>
        <label className="studio-field"><span className="studio-field-label">Name</span>
          <input value={name} onChange={event => setName(event.target.value)} onKeyDown={noEnter}
            aria-invalid={tried && !!problem} aria-describedby="keep-name-problem" autoFocus />
        </label>
        <p id="keep-name-problem" role={tried && (problem || failure) ? 'alert' : undefined} className="field-error">{tried ? (problem ?? failure) : failure}</p>
      </DialogBody>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
        <Button type="button" disabled={!lineages} onClick={keep}>Keep</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>;
}
