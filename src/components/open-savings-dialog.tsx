import { useState, type FormEvent } from 'react';
import { Plus, X } from 'lucide-react';
import { Dialog } from 'radix-ui';
import { Button } from './ui/button';
import { engine, savingsProductRevision, type SavingsSnapshot } from '../engine-api';
import { addSavings, type SavingsIdentity } from '../persistence';

interface OpeningPreview {
  identity: Omit<SavingsIdentity, 'id'>;
  snapshot: SavingsSnapshot;
}

export function OpenSavingsDialog({ onOpened }: { onOpened: (id: string) => void }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [preview, setPreview] = useState<OpeningPreview>();

  function clearPreview() {
    setPreview(undefined);
    setError('');
  }

  async function previewOpening(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    const name = String(values.get('name')).trim();
    const openedOn = String(values.get('openedOn'));
    if (!name) {
      setError('Enter an account name.');
      return;
    }
    clearPreview();
    setBusy(true);
    try {
      const snapshot = await engine.call('open_savings_account', {
        product_revision: savingsProductRevision,
        opened_on: openedOn,
        opening_deposit: String(values.get('deposit')).trim() || null,
        margin: String(values.get('margin')).trim(),
      });
      setPreview({ identity: { name, openedOn, productRevision: savingsProductRevision }, snapshot });
    } catch (failure) {
      setError(String(failure));
    } finally {
      setBusy(false);
    }
  }

  async function openAccount() {
    if (!preview) return;
    setBusy(true);
    setError('');
    try {
      const record = await addSavings(preview.identity, preview.snapshot);
      setOpen(false);
      clearPreview();
      onOpened(record.identity.id);
    } catch (failure) {
      setError(String(failure));
    } finally {
      setBusy(false);
    }
  }

  return <Dialog.Root open={open} onOpenChange={value => {
    if (!value && busy) return;
    clearPreview();
    setOpen(value);
  }}>
    <Dialog.Trigger asChild><Button><Plus aria-hidden="true" /> New account</Button></Dialog.Trigger>
    <Dialog.Portal>
      <Dialog.Overlay className="sheet-overlay" />
      <Dialog.Content className="sheet">
        <div className="sheet-header">
          <div><Dialog.Title>New account</Dialog.Title>
            <Dialog.Description>Tiered Savings · Published revision 2</Dialog.Description></div>
          <Dialog.Close asChild><Button variant="ghost" size="icon" aria-label="Close new account" disabled={busy}><X /></Button></Dialog.Close>
        </div>
        <form className="sheet-form" onSubmit={previewOpening} onInput={clearPreview}>
          <div className="field-grid">
            <label>Account name<input name="name" maxLength={80} autoComplete="off" required disabled={busy} /></label>
            <label>Opening date<input name="openedOn" type="date" min="2027-01-01" defaultValue="2027-01-04" required disabled={busy} /></label>
            <label>Opening deposit (USD)<input name="deposit" inputMode="decimal" placeholder="Optional" disabled={busy} /></label>
            <label>Annual margin (decimal)<input name="margin" inputMode="decimal" defaultValue="0" required disabled={busy} /></label>
          </div>
          <Button type="submit" variant="outline" disabled={busy}>{busy && !preview ? 'Preparing…' : 'Preview opening'}</Button>
        </form>
        {error && <p role="alert" className="notice error">{error}</p>}
        {preview && <section className="sheet-results">
          <div className="panel-head"><div><h2>{preview.identity.name}</h2>
            <p>Opening balance USD {preview.snapshot.balance} · {preview.snapshot.ledger.length} {preview.snapshot.ledger.length === 1 ? 'posting' : 'postings'}</p>
          </div></div>
          <div className="sheet-footer">
            <Dialog.Close asChild><Button variant="outline" disabled={busy}>Cancel</Button></Dialog.Close>
            <Button onClick={() => void openAccount()} disabled={busy}>{busy ? 'Saving…' : 'Open account'}</Button>
          </div>
        </section>}
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>;
}
