import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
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

export default defineConfig(({ command }) => {
  const engine = command === 'build' ? versionedEngine() : undefined;
  return {
    plugins: [react(), tailwindcss(), engine?.plugin],
    define: { __ENGINE_DIRECTORY__: JSON.stringify(engine?.directory ?? 'engine/') },
  };
});
