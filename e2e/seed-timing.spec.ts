import { test, expect, webkit } from '@playwright/test';

// First load on a fresh profile seeds the whole demo workspace into OPFS. Not part of the gate: run with SEED_TIMING=1.
// `e2e/fixtures.ts` shares one seeded profile across tests, so this spec makes its own, empty one.
test('first load seeds the demo workspace', async ({ browser, browserName, baseURL, headless, viewport }, testInfo) => {
  test.skip(!process.env.SEED_TIMING, 'measurement only: set SEED_TIMING=1');
  // WebKit's ephemeral contexts refuse OPFS, so it needs a persistent one. Its OPFS data outlives the
  // profile folder (kept per origin), so empty it from a blank same-origin page before timing.
  const context =
    browserName === 'webkit'
      ? await webkit.launchPersistentContext(testInfo.outputPath('profile'), { baseURL, headless, viewport })
      : await browser.newContext();
  if (browserName === 'webkit') {
    const blank = await context.newPage();
    await blank.route('**/blank-for-reset.html', (route) => route.fulfill({ contentType: 'text/html', body: '<!doctype html>' }));
    await blank.goto('./blank-for-reset.html');
    const removed = await blank.evaluate(async () => {
      let n = 0;
      const root = await navigator.storage.getDirectory();
      for await (const name of (root as unknown as { keys(): AsyncIterable<string> }).keys()) {
        await root.removeEntry(name, { recursive: true });
        n += 1;
      }
      return n;
    });
    console.log(`opfs-entries-removed ${removed}`);
    await blank.close();
  }
  const page = await context.newPage();
  const started = Date.now();
  await page.goto('./#/accounts');
  await expect(page.getByRole('row').filter({ hasText: 'Student Loan' })).toBeVisible({ timeout: 120_000 });
  const elapsed = Date.now() - started;
  console.log(`seed-ms ${elapsed}`);
  await context.close();
});
