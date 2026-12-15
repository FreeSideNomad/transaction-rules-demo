import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { CheckCircle2, Code2 } from 'lucide-react';
import { AccountHttpError, type AccountApi, type CalendarRevision, type Diagnostic, type PublishedAccountType } from '../../account-api';
import { configurationNote } from '../../lib/configuration-note';
import { asConfiguration, configurationProblem, type Configuration } from '../../lib/configuration-doc';
import { calendarNote } from '../../lib/calendar-bindings';
import { splitDiagnostics } from '../../lib/presentation-diagnostics';
import { joinNotes, presentationNote } from '../../lib/presentation-note';
import { prune, same, type Presentation } from '../../lib/presentation-doc';
import { calendarsKeyProblem, withBoundCalendars, withoutCalendars } from '../../lib/configuration-calendars';
import { displayModelName } from '../../lib/model-name';
import { Badge, Notice, PageTitle } from '../page-chrome';
import { Button } from '../ui/button';
import { useUnsavedGuard } from '../use-unsaved-guard';
import { studioRevisionPath } from './studio-paths';
import { ConfigurationEditor } from './configuration-editor';
import { PresentationEditor } from './presentation-editor';
import { describePublishFailure, latestRevisionOf, PublishErrors } from './publish-failure';

const template = JSON.stringify({
  name: '', positions: [], properties: [], dates: [], rates: [], transaction_types: [], schedule_types: [],
  scheduled_transactions: [], triggered_transactions: [], instalment: null,
}, null, 2);

const pretty = (value: unknown) => value == null ? '' : JSON.stringify(value, null, 2);

function parse(text: string, what: string, optional = false): Record<string, unknown> | undefined {
  if (optional && !text.trim()) return undefined;
  try {
    const value: unknown = JSON.parse(text);
    if (value && typeof value === 'object' && !Array.isArray(value)) return value as Record<string, unknown>;
    throw new Error('expected a JSON object');
  } catch (failure) {
    throw new Error(what + ' is not valid JSON: ' + (failure instanceof Error ? failure.message : String(failure)));
  }
}

export function AccountTypeEditor({ base, bind, api }: { base?: string; bind?: string; api: AccountApi }) {
  const [configuration, setConfiguration] = useState(base ? '' : template);
  const [document, setDocument] = useState<Presentation>();
  const [baseDocument, setBaseDocument] = useState<Presentation>();
  const [baseConfiguration, setBaseConfiguration] = useState<Configuration>();
  const [jsonError, setJsonError] = useState('');
  const [noteText, setNoteText] = useState('');
  const [noteEdited, setNoteEdited] = useState(false);
  const [bindings, setBindings] = useState<PublishedAccountType['calendars']>([]);
  const [options, setOptions] = useState<Record<string, CalendarRevision[]>>({});
  const [chosen, setChosen] = useState<Record<string, string>>({});
  // What the editor opened with, to tell whether leaving would lose anything.
  // A new Account Type opens as the template, with no calendar picks.
  const [loaded, setLoaded] = useState<{ text: string; chosen: Record<string, string> } | undefined>(
    base ? undefined : { text: template, chosen: {} });
  const [loading, setLoading] = useState(Boolean(base));
  const [loadFailed, setLoadFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [diagnostics, setDiagnostics] = useState<Diagnostic[]>([]);
  const [failureCode, setFailureCode] = useState<string>();
  const [latest, setLatest] = useState<string>();
  useEffect(() => {
    if (!base) return;
    let active = true;
    api.getType(base).then(async found => {
      const bound = found.calendars ?? [];
      const lists = await Promise.all(bound.map(binding => api.listCalendars(binding.name)));
      if (!active) return;
      const byName: Record<string, CalendarRevision[]> = {};
      const picks: Record<string, string> = {};
      bound.forEach((binding, index) => {
        const revisions = [...lists[index]].sort((a, b) => b.number - a.number);
        byName[binding.name] = revisions;
        picks[binding.name] = bind && revisions.some(item => item.revision === bind) ? bind : binding.revision;
      });
      const without = withoutCalendars(found.configuration, bound.length > 0);
      setConfiguration(pretty(without));
      setLoaded({ text: pretty(without), chosen: picks });
      setBaseConfiguration(asConfiguration(without));
      setDocument(found.presentation ?? undefined);
      setBaseDocument(found.presentation ?? undefined);
      setBindings(bound);
      setOptions(byName);
      setChosen(picks);
      setLoading(false);
    }).catch(failure => { if (active) { setError(String(failure)); setLoadFailed(true); setLoading(false); } });
    return () => { active = false; };
  }, [api, base, bind]);
  const currentConfiguration = useMemo(() => {
    try {
      const value = parse(configuration, 'Configuration')!;
      return configurationProblem(value) ? undefined : asConfiguration(value);
    } catch { return undefined; }
  }, [configuration]);
  const note = noteEdited ? noteText : joinNotes([calendarNote(bindings, chosen, options),
    currentConfiguration ? configurationNote(baseConfiguration, currentConfiguration) : '',
    presentationNote(baseDocument, document && prune(document))]);
  const describedConfiguration = useMemo(() => {
    let config: Record<string, unknown>;
    try { config = parse(configuration, 'Configuration')!; } catch { return undefined; }
    const bodies = bindings.map(binding => options[binding.name]?.find(item => item.revision === chosen[binding.name])?.calendar);
    return bindings.length > 0 && bodies.every(Boolean) ? withBoundCalendars(config, bodies as Record<string, unknown>[]) : config;
  }, [configuration, bindings, options, chosen]);
  const split = useMemo(() => splitDiagnostics(failureCode, diagnostics), [failureCode, diagnostics]);
  const publishDiagnostics = split.presentation;
  const keyProblem = calendarsKeyProblem(configuration, bindings.length > 0);
  const reset = () => { setStatus(''); setError(''); setDiagnostics([]); setFailureCode(undefined); setLatest(undefined); };
  const dirty = Boolean(loaded) && (configuration !== loaded!.text || !same(document, baseDocument)
    || Boolean(jsonError) || noteEdited || !same(chosen, loaded!.chosen));
  const release = useUnsavedGuard(dirty);

  async function run(event: FormEvent | undefined, publish: boolean) {
    event?.preventDefault();
    reset();
    let config: Record<string, unknown> | undefined;
    if (jsonError) { setError(jsonError); return; }
    try {
      config = parse(configuration, 'Configuration');
    } catch (failure) {
      setError((failure as Error).message);
      return;
    }
    if (keyProblem) { setError(keyProblem); return; }
    setBusy(true);
    try {
      if (publish) {
        const published = await api.publishType(config!, {
          ...(document && { presentation: prune(document) }), ...(base && { base_revision: base }),
          ...(bindings.length > 0 && { calendars: bindings.map(binding => chosen[binding.name]) }), ...(note.trim() && { note: note.trim() }),
        });
        release();
        window.location.hash = studioRevisionPath(published.product_revision);
        return;
      }
      const bodies = bindings.map(binding => options[binding.name]?.find(item => item.revision === chosen[binding.name])?.calendar);
      const full = bindings.length > 0 && bodies.every(Boolean) ? withBoundCalendars(config!, bodies as Record<string, unknown>[]) : config!;
      const { descriptor, display } = await api.describeType(full, document && prune(document));
      setStatus('Valid. ' + display.account_type.label + ' has ' + descriptor.positions.length + ' positions.');
    } catch (failure) {
      const failed = describePublishFailure(failure);
      setError(failed.message);
      setDiagnostics(failed.diagnostics);
      setFailureCode(failure instanceof AccountHttpError ? failure.code : undefined);
      if (failed.conflict && base) void api.getType(base).then(found => latestRevisionOf(api, found.lineage)).then(setLatest).catch(() => undefined);
    } finally {
      setBusy(false);
    }
  }

  // noValidate: the opening form preview inside has required inputs that must not block publishing.
  return <form noValidate onSubmit={event => void run(event, true)}>
    <PageTitle title={base ? 'Edit Account Type' : 'New Account Type'}
      description="Publishing creates a new immutable revision. Existing accounts stay on the revision they opened with.">
      <Button type="button" variant="outline" disabled={busy || loading || loadFailed || Boolean(jsonError)} onClick={() => void run(undefined, false)}>
        <CheckCircle2 />Validate</Button>
      <Button type="submit" disabled={busy || loading || loadFailed || Boolean(keyProblem) || Boolean(jsonError)}>Publish revision</Button>
    </PageTitle>
    <Notice text={status} />
    <Notice text={keyProblem ?? ''} error />
    <Notice text={jsonError} error />
    <PublishErrors error={error} latest={latest} diagnostics={split.other} />
    <section className="panel">
      <div className="panel-head"><div className="inline-icon"><Code2 size={17} /><h2>Account Type configuration</h2></div><Badge>JSON</Badge></div>
      <div className="panel-body">
        <ConfigurationEditor api={api} text={configuration} onText={text => { setConfiguration(text); reset(); }} diagnostics={split.configuration}
          busy={busy || loading} loading={loading} document={document} base={base} bound={bindings.map(binding => binding.name)} jsonError={jsonError}
          onPresentationChange={next => { setDocument(next); reset(); }} hint={bindings.length > 0 ? 'Calendars are chosen above; edit holidays on the Calendars page.' : undefined} />
      </div>
    </section>
    {bindings.length > 0 && <section className="panel">
      <div className="panel-head"><h2>Calendars</h2></div>
      <div className="panel-body">
        {bindings.map(binding => <label key={binding.name} className="note-field">{'Calendar ' + displayModelName(binding.name)}
          <select value={chosen[binding.name]} disabled={busy || loading} aria-describedby="calendar-hint"
            onChange={event => { setChosen({ ...chosen, [binding.name]: event.target.value }); reset(); }}>
            {options[binding.name]?.some(item => item.revision === chosen[binding.name]) === false
              && <option value={chosen[binding.name]}>{'revision ' + binding.number}</option>}
            {options[binding.name]?.map(item => <option key={item.revision} value={item.revision}>{'revision ' + item.number}</option>)}
          </select>
        </label>)}
        <p className="hint" id="calendar-hint">Publishing copies the selected calendar revisions into the configuration.</p>
      </div>
    </section>}
    <section className="panel">
      <div className="panel-head"><div className="inline-icon"><Code2 size={17} /><h2>Presentation document</h2></div><Badge>optional</Badge></div>
      <div className="panel-body">
        <PresentationEditor document={document} onChange={next => { setDocument(next); reset(); }} jsonError={jsonError}
          onJsonError={setJsonError} configuration={describedConfiguration} api={api} publishDiagnostics={publishDiagnostics}
          busy={busy || loading} />
      </div>
    </section>
    <section className="panel"><div className="panel-body">
      <label className="note-field">Note
        <input type="text" value={note} maxLength={200} disabled={busy || loading} onChange={event => { setNoteText(event.target.value); setNoteEdited(true); }} />
      </label>
    </div></section>
  </form>;
}
