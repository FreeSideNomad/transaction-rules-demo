import {
  type AccountTypeDescriptor, type ConfiguredAccount, type PublishedAccountType,
} from './account-api';
export function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('transaction-rules-demo-rest', 1);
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

const typePrefix = 'account-type:';
export const configuredAccountKey = (id: string) => 'configured-account:' + id;
const configuredPrefix = configuredAccountKey('');

async function listByPrefix<T>(prefix: string): Promise<T[]> {
  const database = await openDatabase();
  try {
    return await new Promise((resolve, reject) => {
      const range = IDBKeyRange.bound(prefix, prefix + '\uffff');
      const request = database.transaction('accounts').objectStore('accounts').getAll(range);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  } finally {
    database.close();
  }
}

async function addRecord<T>(key: string, record: T): Promise<T> {
  const database = await openDatabase();
  try {
    return await new Promise((resolve, reject) => {
      const transaction = database.transaction('accounts', 'readwrite');
      transaction.objectStore('accounts').add(record, key);
      transaction.oncomplete = () => resolve(record);
      transaction.onabort = () => reject(transaction.error);
    });
  } finally {
    database.close();
  }
}

export function publishAccountType(configuration: unknown, descriptor: AccountTypeDescriptor) {
  const product_revision = crypto.randomUUID();
  return addRecord(typePrefix + product_revision, { product_revision, configuration, descriptor });
}

export function listPublishedAccountTypes() {
  return listByPrefix<PublishedAccountType>(typePrefix);
}

export function readAccountType(revision: string) {
  return readAccount<PublishedAccountType>(typePrefix + revision);
}

export function listConfiguredAccounts() {
  return listByPrefix<ConfiguredAccount>(configuredPrefix);
}

export function readConfiguredAccount(id: string) {
  return readAccount<ConfiguredAccount>(configuredAccountKey(id));
}

export async function ensureSeedAccount(record: ConfiguredAccount) {
  const key = configuredAccountKey(record.id);
  try {
    return await addRecord(key, record);
  } catch (error) {
    if (!(error instanceof DOMException) || error.name !== 'ConstraintError') throw error;
    const existing = await readConfiguredAccount(record.id);
    if (!existing) throw error;
    return existing;
  }
}
