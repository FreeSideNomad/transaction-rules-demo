import { useState } from 'react';
import { requestLog, type RequestLogEntry } from '../worker-fetch';
import { Button } from './ui/button';

/** Development only: worker requests do not appear in the Network tab. */
export function RequestLogPanel() {
  const [entries, setEntries] = useState<RequestLogEntry[]>([]);
  const refresh = () => void requestLog().then(setEntries);
  return <details className="request-log" onToggle={event => { if (event.currentTarget.open) refresh(); }}>
    <summary>Request log</summary>
    <div className="request-log-body">
      <Button variant="outline" size="sm" onClick={refresh}>Refresh</Button>
      {entries.length === 0 ? <p>No requests yet.</p> : <ol>{entries.toReversed().map((entry, index) =>
        <li key={index}>
          <details>
            <summary><code>{entry.status} {entry.method} {entry.path}</code> · {entry.ms} ms</summary>
            {entry.request && <pre>{entry.request}</pre>}
            <pre>{entry.response}</pre>
          </details>
        </li>)}</ol>}
    </div>
  </details>;
}
