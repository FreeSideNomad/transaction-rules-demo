import { useState } from 'react';
import { Download, RotateCcw, Upload } from 'lucide-react';
import { AccountHttpError, type AccountApi } from '../account-api';
import { Notice, PageTitle } from './page-chrome';
import { Button } from './ui/button';
import { ActionDialog } from './action-dialog';
import { announceWorkspaceReplaced } from './tour/tour-provider';
import { parseWorkspaceFile } from '../lib/workspace-file';

function ResetSection({ api, onDone }: {
  api: AccountApi; onDone: (message: string) => void;
}) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function reset() {
    setBusy(true);
    setError('');
    try {
      await api.resetWorkspace();
      announceWorkspaceReplaced();
      setConfirming(false);
      onDone('Workspace reset. The demo accounts and product revisions are restored.');
    } catch (failure) {
      setError(String(failure));
    } finally {
      setBusy(false);
    }
  }
  return <section className="panel">
    <div className="panel-head"><h2>Reset to demo data</h2></div>
    <div className="panel-body workspace-actions">
      <p>Deletes every account, posting and published revision in this browser, then restores the bundled demo accounts.</p>
      <Button variant="outline" onClick={event => { event.currentTarget.focus(); setConfirming(true); }}>
        <RotateCcw size={16} aria-hidden="true" /> Reset to demo data</Button>
    </div>
    {confirming && <ActionDialog open title="Reset to demo data" busy={busy} error={error} initialFocus="primary"
      summary="Deletes every account and revision in this browser and restores the demo data."
      onOpenChange={next => { if (!next) { setConfirming(false); setError(''); } }}
      primary={{ label: 'Reset', variant: 'destructive', onClick: () => void reset() }} />}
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

function ImportSection({ api, onDone }: Pick<Report, 'onDone'> & { api: AccountApi }) {
  const [file, setFile] = useState<File | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function load() {
    if (!file) return;
    setBusy(true);
    setError('');
    try {
      let text: string;
      try {
        text = await file.text();
      } catch {
        // A file that cannot be read is reported as before, not as the browser's error.
        text = '';
      }
      const parsed = parseWorkspaceFile(text);
      if ('error' in parsed) {
        setError(parsed.error);
        return;
      }
      await api.importWorkspace(parsed.document);
      announceWorkspaceReplaced();
      setConfirming(false);
      // The chosen file stays chosen, so the button that opened the dialog is still there to take focus back.
      onDone('Workspace imported.');
    } catch (failure) {
      setError(failure instanceof AccountHttpError ? failure.message : String(failure));
    } finally {
      setBusy(false);
    }
  }
  return <section className="panel">
    <div className="panel-head"><h2>Import</h2></div>
    <div className="panel-body workspace-actions">
      <p>Replaces everything in this browser with the contents of a workspace file saved by Export.</p>
      <label className="field">Workspace file
        <input type="file" accept="application/json,.json"
          onChange={event => setFile(event.target.files?.[0] ?? null)} />
      </label>
      <Button variant="outline" disabled={!file} onClick={event => { event.currentTarget.focus(); setConfirming(true); }}>
        <Upload size={16} aria-hidden="true" /> Import…</Button>
    </div>
    {confirming && file && <ActionDialog open title="Import workspace" busy={busy} error={error} initialFocus="primary"
      summary={`Replaces everything in this browser with ${file.name}.`}
      onOpenChange={next => { if (!next) { setConfirming(false); setError(''); } }}
      primary={{ label: 'Import', variant: 'destructive', onClick: () => void load() }} />}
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
    <ImportSection api={api} onDone={done} />
    <ResetSection api={api} onDone={done} />
  </>;
}
