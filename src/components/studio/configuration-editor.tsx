import { useMemo } from 'react';
import { Tabs } from 'radix-ui';
import type { Diagnostic } from '../../account-api';
import { asConfiguration, type Configuration } from '../../lib/configuration-doc';
import { locateConfiguration } from '../../lib/configuration-diagnostics';
import { DiagnosticsProvider } from './diagnostics-context';
import { TransactionsEditor } from './transactions-editor';

function parseConfiguration(text: string): Configuration | undefined {
  try {
    const value: unknown = JSON.parse(text);
    if (value && typeof value === 'object' && !Array.isArray(value)) return asConfiguration(value as Record<string, unknown>);
  } catch { /* the Advanced tab shows the text as typed */ }
  return undefined;
}

export function ConfigurationEditor({ text, onText, diagnostics, busy, hint }: {
  text: string; onText: (next: string) => void; diagnostics: Diagnostic[]; busy: boolean; hint?: string;
}) {
  const configuration = useMemo(() => parseConfiguration(text), [text]);
  return <DiagnosticsProvider diagnostics={diagnostics}>
    {diagnostics.length > 0 && <div role="alert" className="notice error"><ul>
      {diagnostics.map((item, index) => <li key={index}><strong>{locateConfiguration(item.path, configuration)}</strong> {item.message}</li>)}
    </ul></div>}
    <Tabs.Root defaultValue="transactions">
      <Tabs.List className="tabs-list" aria-label="Configuration sections">
        <Tabs.Trigger value="transactions">Transactions</Tabs.Trigger>
        <Tabs.Trigger value="advanced">Advanced (JSON)</Tabs.Trigger>
      </Tabs.List>
      <Tabs.Content value="transactions">
        {configuration
          ? <div onKeyDown={event => {
            // Enter in a text box must not submit (publish) the surrounding form.
            if (event.key === 'Enter' && event.target instanceof HTMLInputElement) event.preventDefault();
          }}><TransactionsEditor configuration={configuration} busy={busy}
            onChange={next => onText(JSON.stringify(next, null, 2))} /></div>
          : <p className="notice error">Fix the JSON in Advanced (JSON) to edit here.</p>}
      </Tabs.Content>
      <Tabs.Content value="advanced">
        <label className="code-field"><textarea aria-label="Account Type configuration JSON" value={text} spellCheck={false} rows={20}
          disabled={busy} onChange={event => onText(event.target.value)} /></label>
        {hint && <p className="hint">{hint}</p>}
      </Tabs.Content>
    </Tabs.Root>
  </DiagnosticsProvider>;
}
