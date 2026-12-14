import type { MortgageInputs, SavingsProductRevision, SavingsSnapshot } from './engine-api';

export interface SavingsIdentity {
  id: string;
  name: string;
  openedOn: string;
  productRevision: SavingsProductRevision;
}

export interface SavedAccount {
  revision: number;
  snapshot: SavingsSnapshot;
  identity?: SavingsIdentity;
}

export class SavingsRevisionConflict extends Error {
  constructor() {
    super('This account changed in another tab. Review a fresh preview before applying.');
  }
}

const userAccountPrefix = 'savings-account:';
const accountKey = (id?: string) => id ? userAccountPrefix + id : 'tiered-savings';

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('transaction-rules-demo', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('accounts');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function readAccount<T>(key: string): Promise<T | undefined> {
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

export function readSavings(id?: string): Promise<SavedAccount | undefined> {
  return readAccount(accountKey(id));
}

interface SavedMortgage {
  state: string;
  inputs: MortgageInputs;
}

const mortgageKey = 'fixed-mortgage-scenario';

export function readMortgage(): Promise<SavedMortgage | undefined> {
  return readAccount(mortgageKey);
}

export async function saveMortgage(scenario: SavedMortgage): Promise<void> {
  const database = await openDatabase();
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction('accounts', 'readwrite');
      transaction.oncomplete = () => resolve();
      transaction.onabort = () => reject(transaction.error);
      transaction.objectStore('accounts').put(scenario, mortgageKey);
    });
  } finally {
    database.close();
  }
}

export interface OpenedSavings {
  revision: number;
  snapshot: SavingsSnapshot;
  identity: SavingsIdentity;
}

export async function listOpenedSavings(): Promise<OpenedSavings[]> {
  const database = await openDatabase();
  try {
    return await new Promise((resolve, reject) => {
      const range = IDBKeyRange.bound(userAccountPrefix, userAccountPrefix + '\uffff');
      const request = database.transaction('accounts').objectStore('accounts').getAll(range);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  } finally {
    database.close();
  }
}

export async function addSavings(
  identity: Omit<SavingsIdentity, 'id'>,
  snapshot: SavingsSnapshot,
): Promise<OpenedSavings> {
  const database = await openDatabase();
  const id = crypto.randomUUID();
  const saved = { identity: { ...identity, id }, snapshot, revision: 1 };
  try {
    return await new Promise((resolve, reject) => {
      const transaction = database.transaction('accounts', 'readwrite');
      transaction.oncomplete = () => resolve(saved);
      transaction.onabort = () => reject(transaction.error);
      transaction.objectStore('accounts').add(saved, accountKey(id));
    });
  } finally {
    database.close();
  }
}

export async function saveSavings(snapshot: SavingsSnapshot, expectedRevision: number, id?: string): Promise<SavedAccount> {
  const database = await openDatabase();
  try {
    return await new Promise((resolve, reject) => {
      const transaction = database.transaction('accounts', 'readwrite');
      const accounts = transaction.objectStore('accounts');
      const key = accountKey(id);
      const current = accounts.get(key);
      const saved: SavedAccount = { revision: expectedRevision + 1, snapshot };
      let stale = false;
      current.onsuccess = () => {
        if ((id && !current.result) || (current.result?.revision ?? 0) !== expectedRevision) {
          stale = true;
          transaction.abort();
          return;
        }
        if (current.result?.identity) saved.identity = { ...current.result.identity, productRevision: snapshot.productRevision };
        accounts.put(saved, key);
      };
      transaction.oncomplete = () => resolve(saved);
      transaction.onabort = () => reject(stale ? new SavingsRevisionConflict() : transaction.error);
    });
  } finally {
    database.close();
  }
}
