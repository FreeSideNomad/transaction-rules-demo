import { defineConfig, devices } from '@playwright/test';

// The suite runs a production build under the GitHub Pages base path. It builds into its
// own folder so it never replaces the `dist/` that CI uploads to Pages.
const base = '/transaction-rules-demo/';
const port = 4317;

export default defineConfig({
  testDir: 'e2e',
  retries: 0,
  forbidOnly: !!process.env.CI,
  timeout: 90_000,
  // Playwright's WebKit keeps OPFS in one store per origin for every persistent profile, so
  // parallel WebKit tests would share (and race on) one database. Chromium isolates each
  // context's OPFS, so the Pages workflow passes `--workers 3 --shard n/3` for its Chromium-only run.
  workers: 1,
  reporter: 'list',
  // Opening, resetting or importing the workspace reseeds 23 live accounts. On a shared CI
  // runner with three workers that can take longer than 15 s, so CI waits up to 30 s.
  expect: { timeout: process.env.CI ? 30_000 : 15_000 },
  use: {
    baseURL: `http://127.0.0.1:${port}${base}`,
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'webkit', use: { ...devices['Desktop Safari'] } },
    { name: 'firefox', use: { ...devices['Desktop Firefox'] } },
  ],
  webServer: {
    command: `bun run build --mode e2e --base ${base} --outDir dist-e2e --emptyOutDir && bunx vite preview --base ${base} --outDir dist-e2e --host 127.0.0.1 --port ${port} --strictPort`,
    url: `http://127.0.0.1:${port}${base}`,
    // Always start this build: another checkout may be previewing on a nearby port.
    reuseExistingServer: false,
    timeout: 180_000,
  },
});
