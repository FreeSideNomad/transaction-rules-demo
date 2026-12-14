import type { EngineReply, EngineRequest } from './engine-api';

declare const __ENGINE_DIRECTORY__: string;

interface WasmEngine {
  default: () => Promise<unknown>;
  dispatch: (request: string) => string;
}

let engine: Promise<WasmEngine> | undefined;

self.addEventListener('message', async ({ data }: MessageEvent<EngineRequest>) => {
  try {
    engine ??= (async () => {
      const base = new URL(import.meta.env.BASE_URL, self.location.origin);
      const moduleUrl = new URL(__ENGINE_DIRECTORY__ + 'transaction_rules_browser.js', base).href;
      const wasm: WasmEngine = await import(/* @vite-ignore */ moduleUrl);
      await wasm.default();
      return wasm;
    })();
    const wasm = await engine;
    const result: unknown = JSON.parse(wasm.dispatch(JSON.stringify({ operation: data.operation, ...data.input })));
    self.postMessage({ id: data.id, ok: true, result } satisfies EngineReply);
  } catch (error) {
    self.postMessage({ id: data.id, ok: false, error: String(error) } satisfies EngineReply);
  }
});
