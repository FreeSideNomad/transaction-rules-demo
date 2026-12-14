import { useState } from 'react';
import { RotateCcw } from 'lucide-react';
import type { AccountApi } from '../account-api';
import { Notice, PageTitle } from './page-chrome';
import { Button } from './ui/button';

function ResetSection({ api, onDone, onError }: {
  api: AccountApi; onDone: (message: string) => void; onError: (message: string) => void;
}) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  async function reset() {
    setBusy(true);
    try {
      await api.resetWorkspace();
      onDone('Workspace reset. The demo accounts and product revisions are restored.');
    } catch (failure) {
      onError(String(failure));
    } finally {
      setBusy(false); setConfirming(false);
    }
  }
  return <section className="panel">
    <div className="panel-head"><h2>Reset to demo data</h2></div>
    <div className="panel-body workspace-actions">
      <p>Deletes every account, posting and published revision in this browser, then restores the bundled demo accounts.</p>
      {confirming
        ? <div className="button-row" role="group" aria-label="Confirm reset">
            <Button variant="destructive" disabled={busy} onClick={() => void reset()}>Confirm reset</Button>
            <Button variant="outline" disabled={busy} onClick={() => setConfirming(false)}>Cancel</Button>
          </div>
        : <Button variant="outline" onClick={() => setConfirming(true)}>
            <RotateCcw size={16} aria-hidden="true" /> Reset to demo data</Button>}
    </div>
  </section>;
}

export function WorkspacePage({ api }: { api: AccountApi }) {
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  return <>
    <PageTitle title="Workspace" description="This browser keeps every account and product revision in its own database." />
    <Notice text={error} error />
    <Notice text={message} />
    <ResetSection api={api}
      onDone={text => { setError(''); setMessage(text); }}
      onError={text => { setMessage(''); setError(text); }} />
  </>;
}
