import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig, type Plugin } from 'vite';

function versionedEngine() {
  const filenames = ['transaction_rules_browser.js', 'transaction_rules_browser_bg.wasm'];
  const assets = filenames.map(name => ({
    name,
    source: readFileSync(new URL('public/engine/' + name, import.meta.url)),
  }));
  const hash = createHash('sha256');
  for (const { source } of assets) hash.update(source);
  const directory = 'engine/' + hash.digest('hex').slice(0, 16) + '/';
  const plugin: Plugin = {
    name: 'versioned-engine-assets',
    generateBundle() {
      for (const { name, source } of assets) {
        this.emitFile({ type: 'asset', fileName: directory + name, source });
      }
    },
  };
  return { directory, plugin };
}

const glueModule = 'virtual:transaction-rules-glue';
const gluePath = new URL('public/engine/transaction_rules_browser.js', import.meta.url);
const gluePlugin: Plugin = {
  name: 'service-worker-wasm-glue',
  resolveId: id => id === glueModule ? '\0' + glueModule : undefined,
  load(id) {
    if (id === '\0' + glueModule) {
      this.addWatchFile(fileURLToPath(gluePath));
      return readFileSync(gluePath, 'utf8');
    }
  },
};

export default defineConfig(({ command }) => {
  const engine = command === 'build' ? versionedEngine() : undefined;
  return {
    plugins: [react(), tailwindcss(), gluePlugin, engine?.plugin],
    build: {
      rollupOptions: {
        input: {
          index: fileURLToPath(new URL('index.html', import.meta.url)),
          'account-api-worker': fileURLToPath(new URL('account-api-worker.ts', import.meta.url)),
        },
        output: {
          entryFileNames: chunk => chunk.name === 'account-api-worker' ? '[name].js' : 'assets/[name]-[hash].js',
        },
      },
    },
    define: { __ENGINE_DIRECTORY__: JSON.stringify(engine?.directory ?? 'engine/') },
  };
});
