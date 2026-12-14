import { useEffect, useState, type FormEvent } from 'react';
import { CheckCircle2, Code2 } from 'lucide-react';
import { AccountHttpError, LineageConflict, type AccountApi, type Diagnostic } from '../../account-api';
import { Badge, Notice, PageTitle } from '../page-chrome';
import { Button } from '../ui/button';
import { studioRevisionPath } from './studio-paths';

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

export function AccountTypeEditor({ base, api }: { base?: string; api: AccountApi }) {
  const [configuration, setConfiguration] = useState(base ? '' : template);
  const [presentation, setPresentation] = useState('');
  const [note, setNote] = useState('');
  const [loading, setLoading] = useState(Boolean(base));
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [diagnostics, setDiagnostics] = useState<Diagnostic[]>([]);
  const [latest, setLatest] = useState<string>();
  useEffect(() => {
    if (!base) return;
    let active = true;
    api.getType(base).then(found => {
      if (!active) return;
      setConfiguration(pretty(found.configuration));
      setPresentation(pretty(found.presentation));
      setLoading(false);
    }).catch(failure => { if (active) { setError(String(failure)); setLoading(false); } });
    return () => { active = false; };
  }, [api, base]);
  const reset = () => { setStatus(''); setError(''); setDiagnostics([]); setLatest(undefined); };

  async function run(event: FormEvent | undefined, publish: boolean) {
    event?.preventDefault();
    reset();
    let config: Record<string, unknown> | undefined;
    let document: Record<string, unknown> | undefined;
    try {
      config = parse(configuration, 'Configuration');
      document = parse(presentation, 'Presentation document', true);
    } catch (failure) {
      setError((failure as Error).message);
      return;
    }
    setBusy(true);
    try {
      if (publish) {
        const published = await api.publishType(config!, {
          ...(document && { presentation: document }), ...(base && { base_revision: base }), ...(note.trim() && { note: note.trim() }),
        });
        window.location.hash = studioRevisionPath(published.product_revision);
        return;
      }
      const { descriptor, display } = await api.describeType(config!, document);
      setStatus('Valid. ' + display.account_type.label + ' has ' + descriptor.positions.length + ' positions.');
    } catch (failure) {
      if (failure instanceof LineageConflict) {
        setError(failure.message);
        if (base) void api.getType(base).then(found => api.listTypes(found.lineage)).then(list =>
          setLatest(list.reduce((best, item) => item.number > best.number ? item : best).product_revision)).catch(() => undefined);
      } else if (failure instanceof AccountHttpError && failure.diagnostics.length) {
        setDiagnostics(failure.diagnostics);
      } else {
        setError(failure instanceof Error ? failure.message : String(failure));
      }
    } finally {
      setBusy(false);
    }
  }

  return <form onSubmit={event => void run(event, true)}>
    <PageTitle title={base ? 'Edit Account Type' : 'New Account Type'}
      description="Publishing creates a new immutable revision. Existing accounts stay on the revision they opened with.">
      <Button type="button" variant="outline" disabled={busy || loading} onClick={() => void run(undefined, false)}>
        <CheckCircle2 />Validate</Button>
      <Button type="submit" disabled={busy || loading}>Publish revision</Button>
    </PageTitle>
    <Notice text={status} />
    {error && <div role="alert" className="notice error"><span>{error}{latest && <>{' '}
      <a href={studioRevisionPath(latest)}>Open the latest revision</a></>}</span></div>}
    {diagnostics.length > 0 && <div role="alert" className="notice error"><ul>
      {diagnostics.map((item, index) => <li key={index}><code>{item.path}</code> {item.message}</li>)}
    </ul></div>}
    <section className="panel">
      <div className="panel-head"><div className="inline-icon"><Code2 size={17} /><h2>Account Type configuration</h2></div><Badge>JSON</Badge></div>
      <label className="code-field"><textarea aria-label="Account Type configuration JSON" value={configuration} spellCheck={false} rows={20}
          disabled={busy || loading} onChange={event => { setConfiguration(event.target.value); reset(); }} /></label>
    </section>
    <section className="panel">
      <div className="panel-head"><div className="inline-icon"><Code2 size={17} /><h2>Presentation document</h2></div><Badge>JSON, optional</Badge></div>
      <label className="code-field"><textarea aria-label="Presentation document JSON" value={presentation} spellCheck={false} rows={14}
          disabled={busy || loading} onChange={event => { setPresentation(event.target.value); reset(); }} /></label>
    </section>
    <section className="panel"><div className="panel-body">
      <label className="note-field">Note
        <input type="text" value={note} maxLength={200} disabled={busy || loading} onChange={event => setNote(event.target.value)} />
      </label>
    </div></section>
  </form>;
}
