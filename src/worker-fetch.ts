// A fetch-compatible transport to the account REST API in the backend worker.
import { onTestReset } from './lib/test-reset';

export type WorkspaceStatus =
  | { state: 'starting' } | { state: 'ready' }
  | { state: 'locked' } | { state: 'failed'; detail: string };

export interface RequestLogEntry {
  at: number;
  method: string;
  path: string;
  status: number;
  ms: number;
  request: string | null;
  response: string;
}

type Outbound =
  | { type: 'status'; state: WorkspaceStatus['state']; detail: string }
  | { type: 'response'; id: number; status: number; headers: [string, string][]; body: string }
  | { type: 'log'; id: number; entries: RequestLogEntry[] }
  | { type: 'snapshot'; id: number; error?: string };

const base = new URL(import.meta.env.BASE_URL, location.origin);
const listeners = new Set<(status: WorkspaceStatus) => void>();
const pending = new Map<number, (reply: Extract<Outbound, { type: 'response' | 'log' | 'snapshot' }>) => void>();
let status: WorkspaceStatus = { state: 'starting' };
let worker: Worker | undefined;
let unreachable = false;
let nextId = 1;

function publish(next: WorkspaceStatus) {
  if (status.state === 'failed') return;
  status = next;
  for (const listener of listeners) listener(next);
}

function stopped(detail: string) {
  publish({ state: 'failed', detail });
  // The worker will not answer: settle everything still waiting.
  for (const [id, settle] of pending) {
    settle({ type: 'response', id, status: 500, headers: [['Content-Type', 'application/json']],
      body: JSON.stringify({ code: 'internal_error', detail: 'The account service stopped. Reload the page.' }) });
  }
  pending.clear();
}

function connect(): Worker {
  if (worker) return worker;
  worker = new Worker(new URL('./backend-worker.ts', import.meta.url), { type: 'module' });
  worker.onmessage = ({ data }: MessageEvent<Outbound>) => {
    if (data.type === 'status') {
      if (data.state === 'failed') stopped(data.detail);
      else publish({ state: data.state } as WorkspaceStatus);
      return;
    }
    pending.get(data.id)?.(data);
    pending.delete(data.id);
  };
  worker.onerror = event => {
    event.preventDefault();
    unreachable = true;
    stopped(event.message || 'The account service worker could not start.');
  };
  worker.onmessageerror = () => stopped('The account service sent an unreadable message.');
  // End-to-end tests mark a page's first document so its worker starts from the seeded snapshot.
  const restore = import.meta.env.MODE === 'e2e' && (window as { __e2eRestoreOnBoot?: boolean }).__e2eRestoreOnBoot === true;
  worker.postMessage({ type: 'boot', base: base.href, restore });
  return worker;
}

// Release the workspace lock and OPFS handles as soon as the page goes away, even into the
// back/forward cache. A page restored from that cache has no worker, so it starts again.
addEventListener('pagehide', () => { if (worker !== noWorker) worker?.terminate(); });
addEventListener('pageshow', (event: PageTransitionEvent) => { if (event.persisted) location.reload(); });

/** Stands where the worker would: a component test that reaches for it (it posts a request) fails instead of waiting. */
const noWorker = {
  postMessage() { throw new Error('no worker in component tests'); },
  terminate() { throw new Error('no worker in component tests'); },
} as unknown as Worker;

/** Component tests have no worker: they say what status the workspace has, and none is started. */
export function setWorkspaceStatusForTest(next: WorkspaceStatus) {
  worker ??= noWorker;
  status = next;
  for (const listener of listeners) listener(next);
}
onTestReset(() => { worker = undefined; status = { state: 'starting' }; listeners.clear(); });

export function onWorkspaceStatus(listener: (status: WorkspaceStatus) => void): () => void {
  connect();
  listeners.add(listener);
  listener(status);
  return () => { listeners.delete(listener); };
}

function settled(): Promise<WorkspaceStatus> {
  if (status.state !== 'starting') return Promise.resolve(status);
  return new Promise(resolve => {
    const listener = (next: WorkspaceStatus) => {
      if (next.state === 'starting') return;
      listeners.delete(listener);
      resolve(next);
    };
    listeners.add(listener);
  });
}

function send<T extends Outbound>(message: object): Promise<T> {
  const id = nextId++;
  return new Promise(resolve => {
    pending.set(id, reply => resolve(reply as T));
    connect().postMessage({ ...message, id });
  });
}

function json(status: number, code: string, detail: string) {
  return Response.json({ code, detail }, { status });
}

export async function workerFetch(request: Request): Promise<Response> {
  connect();
  const current = await settled();
  if (current.state === 'failed') return json(500, 'internal_error', current.detail);
  const url = new URL(request.url);
  if (url.origin !== base.origin || !url.pathname.startsWith(base.pathname)) {
    return json(404, 'not_found', 'No such account API resource.');
  }
  const path = '/' + url.pathname.slice(base.pathname.length) + url.search;
  const body = request.method === 'GET' || request.method === 'HEAD' ? null : await request.text();
  const sent: [string, string][] = [];
  request.headers.forEach((value, name) => sent.push([name, value]));
  const reply = await send<Extract<Outbound, { type: 'response' }>>({
    type: 'request', method: request.method, path, headers: sent, body,
  });
  const headers = new Headers(reply.headers);
  const location = headers.get('Location');
  if (location?.startsWith('/')) headers.set('Location', base.pathname + location.slice(1));
  const empty = reply.status === 204 || reply.status === 205 || reply.status === 304;
  return new Response(empty ? null : reply.body || null, { status: reply.status, headers });
}

/** The worker's record of its last 200 requests, for the dev request log. */
export async function requestLog(): Promise<RequestLogEntry[]> {
  if (unreachable) return [];
  return (await send<Extract<Outbound, { type: 'log' }>>({ type: 'log' })).entries;
}

/**
 * End-to-end test builds only: saves the workspace as the snapshot, or puts the snapshot back
 * in place of the workspace. Resolves to the time it took in milliseconds.
 */
export async function workspaceSnapshot(op: 'snapshot' | 'restore'): Promise<number> {
  connect();
  const current = await settled();
  if (current.state !== 'ready') throw new Error('The workspace is ' + current.state + '.');
  const began = performance.now();
  const reply = await send<Extract<Outbound, { type: 'snapshot' | 'response' }>>({ type: op });
  // A worker that stops before it answers settles every pending request with a 500 response instead.
  if (reply.type !== 'snapshot') throw new Error('The account service stopped before the ' + op + ' finished.');
  if (reply.error) throw new Error(reply.error);
  return Math.round(performance.now() - began);
}
