import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test as base, webkit, type BrowserContext, type Locator, type Page } from '@playwright/test';

// Seeding the demo workspace on a first load takes several seconds, so each Playwright worker seeds it
// once, in one browser context it keeps, and saves it as a snapshot (SQLite's backup API, in OPFS).
// Every test then gets a new page in that context. Its first document clears localStorage and
// sessionStorage and asks the worker to put the snapshot back before it serves a request
// (milliseconds), so the test starts on the seeded workspace as a first visit does, with one load.
// Later loads in the same page (a reload, a navigation) keep what the test wrote.
//
// A test that changes the context itself (offline, a second tab) or must see a truly empty browser
// asks for its own context with `test.use({ freshContext: true })`, and pays for its own seed.
//
// WebKit's ephemeral (private) contexts refuse OPFS: `navigator.storage.getDirectory()` fails
// with UnknownError. A persistent context supports it, as Safari does outside private mode.
// Its OPFS data outlives the profile folder on macOS (Playwright's WebKit keeps it per origin under
// ~/Library/WebKit/org.webkit.Playwright), so WebKit always resets the workspace before its snapshot.
type TestFixtures = { freshContext: boolean };
/** The worker's seeded context, made on first use so a worker whose tests all ask for a fresh context never seeds it. */
type WorkerFixtures = { seededContext: () => Promise<BrowserContext> };

/** Pages handed to a test with the snapshot just restored, still on about:blank. */
const pristine = new WeakSet<Page>();
/** The blank page each worker keeps open in its shared context (see seededContext). */
const keepers = new WeakSet<Page>();
/** The workers' seeded contexts: only their pages may restore the snapshot (see resetWorkspace). */
const seeded = new WeakSet<BrowserContext>();
/** For the isolation guard's red run only: hands out pages without restoring the snapshot. */
const skipRestore = !!process.env.E2E_SKIP_RESTORE;

/** Runs before the app on every document of a test's page; only the first one starts pristine. */
function startPristine() {
  if (!location.protocol.startsWith('http') || sessionStorage.getItem('e2e-started')) return;
  localStorage.clear();
  sessionStorage.clear();
  sessionStorage.setItem('e2e-started', '1');
  (window as { __e2eRestoreOnBoot?: boolean }).__e2eRestoreOnBoot = true;
}

async function settle(page: Page) {
  await page.goto('');
  await expect(savingsLink(page).first()).toBeVisible({ timeout: 120_000 });
}

export const test = base.extend<TestFixtures, WorkerFixtures>({
  freshContext: [false, { option: true }],

  seededContext: [async ({ browser, browserName }, use, workerInfo) => {
    // The project's context options (a device's user agent and scale, locale, colour scheme) apply to the shared
    // context too; the viewport is set on each page. A test that changes one with test.use needs freshContext.
    const { baseURL, userAgent, deviceScaleFactor, isMobile, hasTouch, locale, timezoneId, colorScheme } = workerInfo.project.use;
    const options = { baseURL, userAgent, deviceScaleFactor, isMobile, hasTouch, locale, timezoneId, colorScheme };
    let profile: string | undefined;
    let made: Promise<BrowserContext> | undefined;
    const seed = async () => {
      profile = browserName === 'webkit' ? mkdtempSync(join(tmpdir(), 'pw-webkit-')) : undefined;
      const context = profile
        ? await webkit.launchPersistentContext(profile, options)
        : await browser.newContext(options);
      const page = await context.newPage();
      await settle(page);
      if (browserName === 'webkit') {
        expect(await page.evaluate(() => window.__resetWorkspace!())).toBe(204);
        await settle(page);
      }
      await page.evaluate(() => window.__snapshotWorkspace!());
      // A blank page stays open for the worker's run: a persistent context (WebKit) closes with its last page.
      // It never loads the app, so it holds no workspace lock.
      keepers.add(await context.newPage());
      seeded.add(context);
      await page.close();
      return context;
    };
    await use(() => (made ??= seed()));
    try {
      if (made) await (await made).close();
    } finally {
      // A caller-supplied profile outlives its persistent context: remove it, even when seeding failed.
      if (profile) rmSync(profile, { recursive: true, force: true });
    }
  }, { scope: 'worker', timeout: 180_000 }],

  // Its own timeout: the first shared-context test of a worker seeds here, which must not eat the test's budget.
  context: [async ({ freshContext, browserName, context, baseURL, headless, viewport, seededContext }, use, testInfo) => {
    if (!freshContext) return use(await seededContext());
    if (browserName !== 'webkit') return use(context);
    const persistent = await webkit.launchPersistentContext(testInfo.outputPath('profile'), { baseURL, headless, viewport });
    await use(persistent);
    await persistent.close();
  }, { timeout: 180_000 }],

  page: async ({ freshContext, context, viewport }, use) => {
    const page = await context.newPage();
    if (!freshContext) {
      if (viewport) await page.setViewportSize(viewport);
      if (!skipRestore) await page.addInitScript(startPristine);
      pristine.add(page);
    }
    await use(page);
    // Every page the test opened in the shared context goes, so none keeps the workspace lock.
    if (!freshContext) await Promise.all(context.pages().filter(open => !keepers.has(open)).map(open => open.close()));
  },
});

export { expect };

declare global {
  interface Window {
    __resetWorkspace?: () => Promise<number>;
    __getApi?: (path: string) => Promise<{ status: number; body: { record: { revision: number } } }>;
    __postApi?: (path: string, body: unknown, headers?: Record<string, string>) => Promise<{ status: number; body: unknown }>;
    __snapshotWorkspace?: () => Promise<number>;
    __restoreWorkspace?: () => Promise<number>;
  }
}

/**
 * Sets localStorage entries before the app runs, on every document of the page. In the shared context the
 * same script first starts the page pristine (see startPristine), so the entries are never cleared after
 * being set: Playwright does not define the order of separate init scripts.
 */
export async function initStorage(page: Page, entries: Record<string, string>) {
  const prelude = pristine.has(page) && !skipRestore ? `(${startPristine})();` : '';
  const sets = Object.entries(entries).map(([key, value]) => `localStorage.setItem(${JSON.stringify(key)}, ${JSON.stringify(value)});`);
  await page.addInitScript(prelude + sets.join(''));
}

export const savingsLink = (page: Page) => page.getByRole('link', { name: 'Open Tiered Savings', exact: true });
/** Turns the account overview charts on (they are off by default; see src/lib/features.ts) for every page load. */
export async function enableCharts(page: Page) {
  await initStorage(page, { 'feature.charts': '1' });
}
export const panel = (page: Page, heading: string) =>
  page.locator('section.panel').filter({ has: page.getByRole('heading', { name: heading, exact: true }) });

// Starts the test on the seeded workspace's account list. A page the fixture has just restored only
// loads it; later in a test, the snapshot is put back (or, in a fresh context, the seed is reset).
export async function resetWorkspace(page: Page) {
  if (pristine.has(page) && page.url() === 'about:blank') return settle(page);
  // A page that has not navigated yet, in a non-persistent fresh context (Chromium, Firefox), has
  // empty OPFS: its first load seeds the workspace, so a second seed would only cost time.
  const engine = page.context().browser()?.browserType().name();
  const fresh = page.url() === 'about:blank' && engine !== undefined && engine !== 'webkit';
  // Before a reset the list may hold a previous test's accounts, whose names can contain this one.
  await settle(page);
  if (fresh) return;
  // Only a worker's seeded context restores its snapshot. A fresh context seeds the workspace again instead: it
  // has no snapshot of this run's, and WebKit's OPFS can still hold one from an earlier run (it outlives profiles).
  const restored = seeded.has(page.context())
    && await page.evaluate(() => window.__restoreWorkspace?.().then(() => true, () => false) ?? false);
  if (!restored) expect(await page.evaluate(() => window.__resetWorkspace!())).toBe(204);
  await page.reload();
  await expect(savingsLink(page)).toBeVisible();
}

/** The dialog of a state-changing action. Its title is the action's label. */
export const actionDialog = (page: Page, title: string) => page.getByRole('dialog', { name: title });

/** Opens an action from its button, fills its dialog, runs its primary button and expects focus to return. */
export async function runInDialog(page: Page, button: string, primary: string, fill: (dialog: Locator) => Promise<void> = async () => {}) {
  const opener = page.getByRole('button', { name: button, exact: true });
  await opener.click();
  const dialog = actionDialog(page, button);
  await fill(dialog);
  await dialog.getByRole('button', { name: primary, exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(opener).toBeFocused();
}

/** After Review opening: Open account opens its confirm dialog, whose primary opens the account. */
export async function confirmOpening(page: Page) {
  await page.getByRole('button', { name: 'Open account', exact: true }).click();
  await actionDialog(page, 'Open account').getByRole('button', { name: 'Open account', exact: true }).click();
}

/** Opens the edit draft of a revision, as the old …/edit link does, and optionally goes to one of its sections. */
export async function openDraft(page: Page, revision: string, section?: RegExp) {
  await page.goto(`#/studio/account-types/${revision}/edit`);
  await expect(page).toHaveURL(/#\/studio\/drafts\/[0-9a-f]+$/);
  await expect(page.locator('[data-tour="studio:draft-state"]')).toBeVisible();
  if (section) await page.getByRole('navigation', { name: 'Draft sections' }).getByRole('link', { name: section }).click();
}

/** Publish… then Publish in the dialog, optionally with a note. The dialog's own title says what is published. */
export async function publishDraft(page: Page, note?: string) {
  await page.locator('[data-tour="studio:publish"]').click();
  const dialog = page.getByRole('dialog');
  if (note !== undefined) await dialog.getByLabel('Note').fill(note);
  await dialog.locator('[data-tour="studio:publish-confirm"]').click();
}

/** What the browser holds for drafts, as one string, for waiting until an edit has been saved. */
export const storedDrafts = (page: Page) => page.evaluate(() => localStorage.getItem('studio.drafts.v1') ?? '');
