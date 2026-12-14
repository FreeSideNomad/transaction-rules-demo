import { AccountRevisionConflict, type AccountApi } from './account-api';
import { AccountHttpError, accountApiPath } from './account-rest';

declare const __ENGINE_DIRECTORY__: string;

export function createRestAccountApi(base: URL, transport: typeof fetch = fetch): AccountApi {
  const root = new URL(accountApiPath, base);
  const account = (id: string) => 'accounts/' + encodeURIComponent(id);
  const revisions = 'account-type-revisions';
  const ifMatch = (revision: number) => ({ 'If-Match': '"' + revision + '"' });

  async function request<T>(path: string, init?: RequestInit): Promise<T> {
    const response = await transport(new URL(path, root), init);
    if (!response.ok) {
      const problem = await response.json().catch(() => undefined);
      if (response.status === 412 && problem?.code === 'revision_conflict') throw new AccountRevisionConflict();
      throw new AccountHttpError(response.status, problem?.code ?? 'http_error', problem?.detail ?? 'Account API request failed.');
    }
    return response.json() as Promise<T>;
  }

  function post<T>(path: string, value?: unknown, headers?: Record<string, string>) {
    return request<T>(path, {
      method: 'POST',
      headers: value === undefined ? headers : { 'Content-Type': 'application/json', ...headers },
      body: value === undefined ? undefined : JSON.stringify(value),
    });
  }

  return {
    describeType: configuration => post('account-type-validations', { configuration }),
    publishType: configuration => post(revisions, { configuration }),
    listTypes: () => request(revisions),
    getType: revision => request(revisions + '/' + encodeURIComponent(revision)),
    previewOpening: (productRevision, inputs) => post('account-opening-previews', { productRevision, inputs }),
    openAccount: (label, previewId) => post('accounts', { label, previewId }),
    listAccounts: () => request('accounts'),
    getAccount: id => request(account(id)),
    getTerms: (id, asOf) => request(account(id) + '/terms?' + new URLSearchParams({ asOf })),
    getPostings: (id, offset, limit) => request(account(id) + '/postings?' + new URLSearchParams({
      offset: String(offset), limit: String(limit),
    })),
    previewAction: (id, revision, action) => post(account(id) + '/previews', { action }, ifMatch(revision)),
    applyAction: (id, revision, previewId) => post(
      account(id) + '/previews/' + encodeURIComponent(previewId) + '/apply', undefined, ifMatch(revision),
    ),
  };
}

function connectBrowserService(base: URL) {
  const serviceWorkers = navigator.serviceWorker;
  if (!serviceWorkers) return Promise.reject(new Error('The local REST API needs service worker support.'));
  const script = new URL(import.meta.env.DEV ? 'account-api-worker.ts' : 'account-api-worker.js', base);
  // Wait for the worker that matches this release's WASM assets.
  if (import.meta.env.PROD) script.searchParams.set('engine', __ENGINE_DIRECTORY__.split('/')[1]);
  return serviceWorkers.register(script, { type: 'module', scope: base.pathname, updateViaCache: 'none' }).then(() => {
    if (serviceWorkers.controller?.scriptURL === script.href) return;
    return new Promise<void>((resolve, reject) => {
      const ready = () => {
        if (serviceWorkers.controller?.scriptURL !== script.href) return;
        clearTimeout(timeout);
        serviceWorkers.removeEventListener('controllerchange', ready);
        resolve();
      };
      const timeout = setTimeout(() => {
        serviceWorkers.removeEventListener('controllerchange', ready);
        reject(new Error('The local REST API did not start. Reload this page to retry.'));
      }, 12_000);
      serviceWorkers.addEventListener('controllerchange', ready);
      ready();
    });
  });
}

const base = new URL(import.meta.env.BASE_URL, window.location.origin);
let connected: Promise<void> | undefined;
export const browserAccountApi = createRestAccountApi(base, async (input, init) => {
  connected ??= connectBrowserService(base).catch(error => {
    connected = undefined;
    throw error;
  });
  await connected;
  return fetch(input, init);
});
