import { useEffect, useRef, useState } from 'react';
import { Tabs } from 'radix-ui';
import type { AccountApi, Diagnostic } from '../../account-api';
import { emptyDocument, type Presentation } from '../../lib/presentation-doc';
import { locate } from '../../lib/presentation-diagnostics';
import { OpeningForm } from '../opening-form';
import { Button } from '../ui/button';
import { DiagnosticsProvider } from './diagnostics-context';
import { LabelsEditor } from './labels-editor';
import { overrideNames } from '../../lib/override-template';
import { RecipeEditor } from './recipe-editor';
import { useDescribe } from './hooks/use-describe';

const pretty = (value: unknown) => value == null ? '' : JSON.stringify(value, null, 2);

export function PresentationEditor({ document, onChange, jsonError, onJsonError, configuration, api, publishDiagnostics, busy }: {
  document: Presentation | undefined;
  onChange: (next: Presentation | undefined) => void;
  jsonError: string;
  onJsonError: (message: string) => void;
  configuration: Record<string, unknown> | undefined;
  api: AccountApi;
  publishDiagnostics: Diagnostic[];
  busy: boolean;
}) {
  const described = useDescribe(api, configuration, document);
  const [text, setText] = useState(pretty(document));
  const typed = useRef<Presentation | undefined>(undefined);
  useEffect(() => {
    if (document !== typed.current) setText(pretty(document));
  }, [document]);

  if (!document) {
    return <section className="panel"><div className="panel-body">
      <p className="empty">No presentation document. Screens use engine names.</p>
      <Button type="button" variant="outline" disabled={busy} onClick={() => onChange(emptyDocument)}>Add presentation document</Button>
    </div></section>;
  }

  const problems = publishDiagnostics.length ? publishDiagnostics : described.current ? [] : described.diagnostics;
  const type = (value: string) => {
    setText(value);
    try {
      const parsed: unknown = JSON.parse(value);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('expected a JSON object');
      typed.current = parsed as Presentation;
      onChange(typed.current);
      onJsonError('');
    } catch (failure) {
      onJsonError('Presentation document is not valid JSON: ' + (failure instanceof Error ? failure.message : String(failure)));
    }
  };
  const fix = <p className="notice error">Fix the JSON in Advanced (JSON) to edit here.</p>;

  return <DiagnosticsProvider diagnostics={problems}>
    {problems.length > 0 && <div role="alert" className="notice error"><ul>
      {problems.map((item, index) => <li key={index}><strong>{locate(item.path, document)}</strong> {item.message}</li>)}
    </ul></div>}
    <Tabs.Root defaultValue="opening">
      <Tabs.List className="tabs-list" aria-label="Presentation sections">
        <Tabs.Trigger value="opening">Opening</Tabs.Trigger>
        <Tabs.Trigger value="labels">Labels</Tabs.Trigger>
        <Tabs.Trigger value="advanced">Advanced (JSON)</Tabs.Trigger>
      </Tabs.List>
      <Tabs.Content value="opening">
        {jsonError ? fix : <div className="recipe-layout" onKeyDown={event => {
          // Enter in a text box must not submit (publish) the surrounding form.
          if (event.key === 'Enter' && event.target instanceof HTMLInputElement) event.preventDefault();
        }}>
          <div>
            <RecipeEditor document={document} names={described.names} display={described.display} onChange={onChange} disabled={busy} overrides={overrideNames(configuration)} />
          </div>
          <section aria-label="Opening form preview" className={described.current ? undefined : 'stale'}>
            <h3>Preview</h3>
            {!described.current && <p className="hint">Fix the problems to update the preview.</p>}
            {described.failure && <p className="hint">The preview could not be updated. {described.failure}</p>}
            {described.display && <OpeningForm key={JSON.stringify(described.display.opening)} display={described.display}
              busy={false} errors={{}} onEdit={() => undefined} onSubmit={() => undefined} nameless preview />}
          </section>
        </div>}
      </Tabs.Content>
      <Tabs.Content value="labels">
        {jsonError ? fix : <LabelsEditor document={document} names={described.names} display={described.display} onChange={onChange} disabled={busy} />}
      </Tabs.Content>
      <Tabs.Content value="advanced">
        <label className="code-field"><textarea aria-label="Presentation document JSON" value={text} spellCheck={false} rows={14}
          disabled={busy} onChange={event => type(event.target.value)} /></label>
        <div className="actions">
          <Button type="button" variant="outline" disabled={busy}
            onClick={() => { typed.current = undefined; onJsonError(''); onChange(undefined); }}>Remove presentation document</Button>
        </div>
      </Tabs.Content>
    </Tabs.Root>
  </DiagnosticsProvider>;
}
