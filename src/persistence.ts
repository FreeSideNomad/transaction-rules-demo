import type { SavingsSnapshot } from './engine-api';

interface SavedAccount {
  revision: number;
  snapshot: SavingsSnapshot;
}

const key = 'tiered-savings';

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('transaction-rules-demo', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('accounts');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function readSavings(): Promise<SavedAccount | undefined> {
  const database = await openDatabase();
  try {
    return await new Promise((resolve, reject) => {
      const request = database.transaction('accounts').objectStore('accounts').get(key);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  } finally {
    database.close();
  }
}

export async function saveSavings(snapshot: SavingsSnapshot, expectedRevision: number): Promise<SavedAccount> {
  const database = await openDatabase();
  try {
    return await new Promise((resolve, reject) => {
      const transaction = database.transaction('accounts', 'readwrite');
      const accounts = transaction.objectStore('accounts');
      const current = accounts.get(key);
      const saved = { revision: expectedRevision + 1, snapshot };
      let stale = false;
      current.onsuccess = () => {
        if ((current.result?.revision ?? 0) !== expectedRevision) {
          stale = true;
          transaction.abort();
          return;
        }
        accounts.put(saved, key);
      };
      transaction.oncomplete = () => resolve(saved);
      transaction.onabort = () => reject(stale ? new Error('The account changed in another tab. Reload and preview again.') : transaction.error);
    });
  } finally {
    database.close();
  }
}
