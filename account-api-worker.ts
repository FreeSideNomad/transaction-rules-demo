/// <reference lib="webworker" />
import init, { dispatch } from 'virtual:transaction-rules-glue';
import { createAccountEngineApi } from './src/account-engine';
import { accountApiPath, createAccountRestHandler } from './src/account-rest';
import { createBrowserRestBackend } from './src/account-rest-backend';
import type { EngineApi } from './src/engine-api';

declare const __ENGINE_DIRECTORY__: string;

const worker = self as unknown as ServiceWorkerGlobalScope;
const base = new URL(worker.registration.scope);
const engineDirectory = import.meta.env.DEV ? 'engine/' : __ENGINE_DIRECTORY__;
const engineUrl = new URL(engineDirectory + 'transaction_rules_browser_bg.wasm', base);
let ready: Promise<unknown> | undefined;
const engine: EngineApi = {
  async call(operation, input) {
    ready ??= init({ module_or_path: engineUrl }).catch(failure => {
      ready = undefined;
      throw failure;
    });
    await ready;
    return JSON.parse(dispatch(JSON.stringify({ operation, ...input })));
  },
};
const handle = createAccountRestHandler(createBrowserRestBackend(createAccountEngineApi(engine)), base);
const prefix = new URL(accountApiPath, base);
worker.addEventListener('install', event => event.waitUntil(worker.skipWaiting()));
worker.addEventListener('activate', event => event.waitUntil(worker.clients.claim()));
worker.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  if (url.origin === prefix.origin && url.pathname.startsWith(prefix.pathname)) {
    event.respondWith(handle(event.request));
  }
});
