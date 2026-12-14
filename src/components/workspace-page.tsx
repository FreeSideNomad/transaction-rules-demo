import { useState } from 'react';
import { Download, RotateCcw, Upload } from 'lucide-react';
import { AccountHttpError, type AccountApi } from '../account-api';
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

type Report = { onDone: (message: string) => void; onError: (message: string) => void };

function today() {
  const now = new Date();
  const two = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
}

function ExportSection({ api, onDone, onError }: Report & { api: AccountApi }) {
  const [busy, setBusy] = useState(false);
  async function download() {
    setBusy(true);
    try {
      const document_ = await api.exportWorkspace();
      const blob = new Blob([JSON.stringify(document_, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `transaction-rules-workspace-${today()}.json`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      onDone('Workspace exported.');
    } catch (failure) {
      onError(failure instanceof AccountHttpError ? failure.message : String(failure));
    } finally {
      setBusy(false);
    }
  }
  return <section className="panel">
    <div className="panel-head"><h2>Export</h2></div>
    <div className="panel-body workspace-actions">
      <p>Saves every account, posting and published revision in this browser as one JSON file.</p>
      <Button variant="outline" disabled={busy} onClick={() => void download()}>
        <Download size={16} aria-hidden="true" /> Export workspace</Button>
    </div>
  </section>;
}

function ImportSection({ api, onDone, onError }: Report & { api: AccountApi }) {
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [inputKey, setInputKey] = useState(0);
  function clear() { setFile(null); setInputKey(key => key + 1); }
  async function load() {
    if (!file) return;
    setBusy(true);
    try {
      let parsed: unknown;
      try {
        parsed = JSON.parse(await file.text());
      } catch {
        onError('This file is not a workspace export.');
        return;
      }
      await api.importWorkspace(parsed);
      onDone('Workspace imported.');
    } catch (failure) {
      onError(failure instanceof AccountHttpError ? failure.message : String(failure));
    } finally {
      setBusy(false); clear();
    }
  }
  return <section className="panel">
    <div className="panel-head"><h2>Import</h2></div>
    <div className="panel-body workspace-actions">
      <p>Replaces everything in this browser with the contents of a workspace file saved by Export.</p>
      <label className="field">Workspace file
        <input key={inputKey} type="file" accept="application/json,.json"
          onChange={event => setFile(event.target.files?.[0] ?? null)} />
      </label>
      {file && <div className="button-row" role="group" aria-label="Confirm import">
        <Button variant="destructive" disabled={busy} onClick={() => void load()}>
          <Upload size={16} aria-hidden="true" /> Confirm import</Button>
        <Button variant="outline" disabled={busy} onClick={clear}>Cancel</Button>
      </div>}
    </div>
  </section>;
}

export function WorkspacePage({ api }: { api: AccountApi }) {
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const done = (text: string) => { setError(''); setMessage(text); };
  const fail = (text: string) => { setMessage(''); setError(text); };
  return <>
    <PageTitle title="Workspace" description="This browser keeps every account and product revision in its own database." />
    <Notice text={error} error />
    <Notice text={message} />
    <ExportSection api={api} onDone={done} onError={fail} />
    <ImportSection api={api} onDone={done} onError={fail} />
    <ResetSection api={api} onDone={done} onError={fail} />
  </>;
}
