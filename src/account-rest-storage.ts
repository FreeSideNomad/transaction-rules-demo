import { AccountRevisionConflict, type AccountPreview, type AccountView, type ConfiguredAccount } from './account-api';
import { AccountHttpError } from './account-rest';
import { configuredAccountKey, openDatabase } from './persistence';

type ActionPreview = { kind: 'action'; accountId: string; revision: number; snapshot: AccountPreview };
type OpeningPreview = { kind: 'opening'; snapshot: AccountView };
type PreviewReceipt = { kind: 'opened' | 'applied'; accountId: string; revision: number };

type Preview = ActionPreview | OpeningPreview | PreviewReceipt;
const previewKey = (id: string) => 'rest-preview:' + id;

export async function storePreview(preview: ActionPreview | OpeningPreview) {
  const id = crypto.randomUUID();
  const db = await openDatabase();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction('accounts', 'readwrite');
      tx.objectStore('accounts').add(preview, previewKey(id));
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error);
    });
    return id;
  } finally {
    db.close();
  }
}

type PreviewCommit = { kind: 'opening'; label: string } | { kind: 'action'; accountId: string; revision: number };

export async function commitPreview(id: string, operation: PreviewCommit): Promise<ConfiguredAccount> {
  const db = await openDatabase();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction('accounts', 'readwrite');
      const records = tx.objectStore('accounts');
      const key = previewKey(id);
      let result: ConfiguredAccount;
      let failure: Error | undefined;
      const abort = (error: Error) => {
        failure = error;
        tx.abort();
      };
      const missing = () => abort(new AccountHttpError(404, 'preview_not_found', 'The requested preview is unavailable.'));

      function loadAccount(accountId: string, collect: (record: ConfiguredAccount) => void) {
        const read = records.get(configuredAccountKey(accountId));
        read.onsuccess = () => {
          const record: ConfiguredAccount | undefined = read.result;
          if (record) collect(record);
          else missing();
        };
      }

      const lookup = records.get(key);
      lookup.onsuccess = () => {
        const preview: Preview | undefined = lookup.result;
        if (operation.kind === 'opening') {
          if (preview?.kind === 'opened') {
            loadAccount(preview.accountId, record => { result = record; });
          } else if (preview?.kind === 'opening') {
            result = { id: crypto.randomUUID(), revision: 1, label: operation.label, snapshot: preview.snapshot };
            records.add(result, configuredAccountKey(result.id));
            records.put({ kind: 'opened', accountId: result.id, revision: result.revision } satisfies PreviewReceipt, key);
          } else missing();
          return;
        }

        if (!preview || !('accountId' in preview) || preview.accountId !== operation.accountId) {
          missing();
          return;
        }

        if (preview.kind === 'applied') {
          loadAccount(operation.accountId, record => {
            if (preview.revision !== operation.revision + 1 || record.revision !== preview.revision) {
              abort(new AccountRevisionConflict());
            } else result = record;
          });
          return;
        }

        if (preview.kind !== 'action') {
          missing();
          return;
        }
        loadAccount(operation.accountId, record => {
          if (record.revision !== operation.revision || preview.revision !== operation.revision) {
            abort(new AccountRevisionConflict());
            return;
          }
          const { projection, ...snapshot } = preview.snapshot;
          result = { ...record, snapshot, revision: record.revision + 1 };
          records.put(result, configuredAccountKey(result.id));
          records.put({ kind: 'applied', accountId: result.id, revision: result.revision } satisfies PreviewReceipt, key);
        });
      };
      tx.oncomplete = () => resolve(result);
      tx.onabort = () => reject(failure ?? tx.error);
    });
  } finally {
    db.close();
  }
}
