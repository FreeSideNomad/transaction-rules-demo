import { useMemo, type ReactNode } from 'react';
import { Tabs } from 'radix-ui';
import type { AccountApi, Diagnostic } from '../../account-api';
import type { Presentation } from '../../lib/presentation-doc';
import { studioRatesPath } from './studio-paths';
import { asConfiguration, configurationProblem, type Configuration } from '../../lib/configuration-doc';
import { locateConfiguration } from '../../lib/configuration-diagnostics';
import { DiagnosticsProvider } from './diagnostics-context';
import { NamesEditor, type Renamed } from './names-editor';
import { SchedulesEditor } from './schedules-editor';
import { InstalmentEditor } from './instalment-editor';
import { TransactionsEditor } from './transactions-editor';
import { useVocabulary } from './use-vocabulary';

type Parsed = { configuration?: Configuration; problem?: string };

function parseConfiguration(text: string): Parsed {
  try {
    const value: unknown = JSON.parse(text);
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      const problem = configurationProblem(value as Record<string, unknown>);
      if (problem) return { problem };
      return { configuration: asConfiguration(value as Record<string, unknown>) };
    }
  } catch { /* the Advanced tab shows the text as typed */ }
  return {};
}

export function ConfigurationEditor({ api, text, onText, diagnostics, busy, loading, hint, document, onPresentationChange, base, bound = [], jsonError, confirmLeave }: {
  api: AccountApi; text: string; onText: (next: string) => void; diagnostics: Diagnostic[]; busy: boolean; loading?: boolean; hint?: string;
  document?: Presentation; onPresentationChange: (next: Presentation | undefined) => void; base?: string; bound?: string[]; jsonError?: string; confirmLeave: () => boolean;
}) {
  const { configuration, problem } = useMemo(() => parseConfiguration(text), [text]);
  const { vocabulary, failure: vocabularyFailure } = useVocabulary(api, configuration);
  const applyRename = (next: Renamed) => {
    // A rename rewrites the presentation document, which would replace the text still being typed.
    if (jsonError) return 'Fix the presentation JSON before renaming.';
    onText(JSON.stringify(next.configuration, null, 2)); onPresentationChange(next.presentation);
  };
  const write = (next: Configuration) => onText(JSON.stringify(next, null, 2));
  const structured = (editor: ReactNode) => configuration
    // Enter in a text box must not submit (publish) the surrounding form.
    ? <div onKeyDown={event => { if (event.key === 'Enter' && event.target instanceof HTMLInputElement) event.preventDefault(); }}>{editor}</div>
    : loading ? <p className="hint">Loading…</p>
      : <div className="notice error"><p>Fix the JSON in Advanced (JSON) to edit here.</p>{problem && <p>{problem}</p>}</div>;
  return <DiagnosticsProvider diagnostics={diagnostics}>
    {diagnostics.length > 0 && <div role="alert" className="notice error"><ul>
      {diagnostics.map((item, index) => <li key={index}><strong>{locateConfiguration(item.path, configuration)}</strong> {item.message}</li>)}
    </ul></div>}
    <Tabs.Root defaultValue="names">
      <Tabs.List className="tabs-list" aria-label="Configuration sections">
        <Tabs.Trigger value="names">Names</Tabs.Trigger>
        <Tabs.Trigger value="schedules">Schedules</Tabs.Trigger>
        <Tabs.Trigger value="transactions">Transactions</Tabs.Trigger>
        <Tabs.Trigger value="instalment">Instalment &amp; constraints</Tabs.Trigger>
        <Tabs.Trigger value="advanced">Advanced (JSON)</Tabs.Trigger>
      </Tabs.List>
      <Tabs.Content value="names">{structured(configuration && <NamesEditor configuration={configuration} document={document} busy={busy}
        ratesHref={base ? studioRatesPath(base) : undefined} nameReadOnly={Boolean(base)} confirmLeave={confirmLeave} onChange={write}
        onRename={applyRename} />)}</Tabs.Content>
      <Tabs.Content value="schedules">{structured(configuration && <SchedulesEditor configuration={configuration} bound={bound} document={document} busy={busy} api={api}
        vocabulary={vocabulary} vocabularyFailure={vocabularyFailure} onChange={write}
        onRename={applyRename} />)}</Tabs.Content>
      <Tabs.Content value="transactions">{structured(configuration && <TransactionsEditor configuration={configuration} document={document} busy={busy} api={api}
        vocabulary={vocabulary} vocabularyFailure={vocabularyFailure} onChange={write} onRename={applyRename} />)}</Tabs.Content>
      <Tabs.Content value="instalment">{structured(configuration && <InstalmentEditor configuration={configuration} busy={busy} api={api}
        vocabulary={vocabulary} vocabularyFailure={vocabularyFailure} onChange={write} />)}</Tabs.Content>
      <Tabs.Content value="advanced">
        <label className="code-field"><textarea aria-label="Account Type configuration JSON" value={text} spellCheck={false} rows={20}
          disabled={busy} onChange={event => onText(event.target.value)} /></label>
        {hint && <p className="hint">{hint}</p>}
      </Tabs.Content>
    </Tabs.Root>
  </DiagnosticsProvider>;
}
