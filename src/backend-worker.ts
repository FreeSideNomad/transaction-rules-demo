/// <reference lib="webworker" />
import init, { handle, mark_changed, note_changes, restore, snapshot, start } from 'virtual:transaction-rules-glue';
import type { RequestLogEntry } from './worker-fetch';

declare const __ENGINE_DIRECTORY__: string;
type Inbound =
  // `restore`: end-to-end test builds put the snapshot back before the workspace opens to requests.
  | { type: 'boot'; base: string; restore?: boolean }
  | { type: 'log'; id: number }
  // End-to-end test builds only: save the workspace as the snapshot, or put the snapshot back.
  | { type: 'snapshot'; id: number } | { type: 'restore'; id: number }
  | { type: 'request'; id: number; method: string; path: string; headers: [string, string][]; body: string | null };
type Reply = { status: number; headers: [string, string][]; body: string };

const scope = self as unknown as DedicatedWorkerGlobalScope;
const lockName = 'transaction-rules-workspace';
let state: 'starting' | 'ready' | 'locked' | 'failed' = 'starting';
let queue = Promise.resolve();
const recent: RequestLogEntry[] = [];
let halt: (reason: Error) => void = () => {};
// Rejects once the WASM instance traps, so a call it left pending still ends.
const halted = new Promise<never>((_, reject) => { halt = reject; });
halted.catch(() => {});

function status(detail = '') { scope.postMessage({ type: 'status', state, detail }); }
function fail(detail: string) {
  if (state === 'failed') return;
  state = 'failed';
  status(detail);
  halt(new Error(detail));
}
const shim = (status: number, code: string, detail: string): Reply =>
  ({ status, headers: [['Content-Type', 'application/json']], body: JSON.stringify({ code, detail }) });

// A Rust panic traps inside a wasm-bindgen future and surfaces only here.
scope.addEventListener('error', event => { event.preventDefault(); fail(String(event.error ?? event.message)); });
scope.addEventListener('unhandledrejection', event => { event.preventDefault(); fail(String(event.reason)); });

function lock(signal?: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    navigator.locks.request(lockName, signal ? { signal } : {}, () => {
      resolve();
      return new Promise<never>(() => {});
    }).catch(reject);
  });
}

const pause = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

async function boot(base: string, fromSnapshot = false) {
  try {
    // After a reload the previous page's worker can hold the lock for a moment.
    await lock(AbortSignal.timeout(3000));
  } catch (failure) {
    if (!(failure instanceof DOMException && ['TimeoutError', 'AbortError'].includes(failure.name))) {
      return fail('This browser cannot lock the workspace: ' + String(failure));
    }
    // Stop here: a queued lock request would let this tab take over silently later.
    state = 'locked'; status();
    return;
  }
  try {
    const directory = import.meta.env.DEV ? 'engine/' : __ENGINE_DIRECTORY__;
    await init({ module_or_path: new URL(directory + 'transaction_rules_browser_bg.wasm', base) });
    // The previous worker may still be releasing its OPFS handles.
    for (let attempt = 1; ; attempt++) {
      try { await Promise.race([start(), halted]); break; }
      catch (failure) { if (state === 'failed' || attempt === 8) throw failure; await pause(250); }
    }
    if (fromSnapshot && import.meta.env.MODE === 'e2e') restore();
    state = 'ready'; status();
  } catch (failure) {
    fail(String(failure));
  }
}

async function serve(request: Extract<Inbound, { type: 'request' }>): Promise<Reply> {
  if (state === 'locked') return shim(423, 'workspace_locked', 'This workspace is open in another tab.');
  if (state === 'failed') return shim(500, 'internal_error', 'The account service stopped. Reload the page.');
  if (state !== 'ready') return shim(503, 'workspace_unavailable', 'The workspace is not ready.');
  try {
    return JSON.parse(await Promise.race([handle(JSON.stringify(request)), halted]));
  } catch (failure) {
    fail(String(failure));
    return shim(500, 'internal_error', 'The account service stopped. Reload the page.');
  }
}

const clip = (text: string | null) => text && text.length > 4000 ? text.slice(0, 4000) + '…' : text;

scope.onmessage = ({ data }: MessageEvent<Inbound>) => {
  if (data.type === 'boot') { void boot(data.base, data.restore); return; }
  if (data.type === 'log') { scope.postMessage({ type: 'log', id: data.id, entries: recent }); return; }
  if (data.type === 'snapshot' || data.type === 'restore') {
    const { id, type } = data;
    queue = queue.then(() => {
      let error: string | undefined;
      if (import.meta.env.MODE !== 'e2e') error = 'Snapshots are for end-to-end test builds.';
      else if (state !== 'ready') error = 'The workspace is not ready.';
      else try { (type === 'snapshot' ? snapshot : restore)(); } catch (failure) { error = String(failure); }
      scope.postMessage({ type: 'snapshot', id, error });
    });
    return;
  }
  const request = data;
  queue = queue.then(async () => {
    const began = performance.now();
    // Test builds mark the workspace when a test may have changed it, so that the next page restores the snapshot only
    // then: before a request that may write (the page can close while it runs), and after any request that did.
    const e2e = import.meta.env.MODE === 'e2e';
    if (e2e && state === 'ready' && request.method !== 'GET') {
      try { mark_changed(); } catch (failure) { fail(String(failure)); }
    }
    const response = await serve(request);
    if (e2e && state === 'ready') {
      try { note_changes(); } catch (failure) { fail(String(failure)); }
    }
    recent.push({
      at: Date.now(), method: request.method, path: request.path, status: response.status,
      ms: Math.round(performance.now() - began), request: clip(request.body), response: clip(response.body) ?? '',
    });
    if (recent.length > 200) recent.shift();
    scope.postMessage({ type: 'response', id: request.id, ...response });
  });
};
