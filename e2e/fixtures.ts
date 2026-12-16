import { expect, test as base, webkit, type Locator, type Page } from '@playwright/test';

// WebKit's ephemeral (private) contexts refuse OPFS: `navigator.storage.getDirectory()` fails
// with UnknownError. A persistent context supports it, as Safari does outside private mode.
// Its OPFS data outlives the profile folder on macOS (Playwright's WebKit keeps it per origin under
// ~/Library/WebKit/org.webkit.Playwright), so the reset below is what isolates WebKit tests.
export const test = base.extend({
  context: async ({ browserName, context, baseURL, headless, viewport }, use, testInfo) => {
    if (browserName !== 'webkit') return use(context);
    const persistent = await webkit.launchPersistentContext(testInfo.outputPath('profile'), { baseURL, headless, viewport });
    await use(persistent);
    await persistent.close();
  },
});

export { expect };

declare global {
  interface Window {
    /** The tour drivers, present only in the e2e and dev builds. */
    __studioDrivers?: import('../src/components/studio/tour-drivers').StudioDrivers;
    __resetWorkspace?: () => Promise<number>;
    __getApi?: (path: string) => Promise<{ status: number; body: { record: { revision: number } } }>;
    __postApi?: (path: string, body: unknown, headers?: Record<string, string>) => Promise<{ status: number; body: unknown }>;
  }
}

export const savingsLink = (page: Page) => page.getByRole('link', { name: 'Open Tiered Savings', exact: true });
export const panel = (page: Page, heading: string) =>
  page.locator('section.panel').filter({ has: page.getByRole('heading', { name: heading, exact: true }) });

// Restore the seed data through the app's own transport, then start from a fresh page.
export async function resetWorkspace(page: Page) {
  // A page that has not navigated yet, in a non-persistent context (Chromium, Firefox), has empty
  // OPFS: its first load seeds the workspace, so a second seed would only cost time.
  // WebKit's persistent contexts share one store per origin, so they are always reset.
  const engine = page.context().browser()?.browserType().name();
  const fresh = page.url() === 'about:blank' && engine !== undefined && engine !== 'webkit';
  await page.goto('');
  // Before a reset the list may hold a previous test's accounts, whose names can contain this one.
  await expect(savingsLink(page).first()).toBeVisible();
  if (fresh) return;
  expect(await page.evaluate(() => window.__resetWorkspace!())).toBe(204);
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

/** Turns the unfinished new Studio on for this page before it navigates. Only new-Studio specs call it. */
export async function enableStudioNext(page: Page) {
  await page.addInitScript(() => localStorage.setItem('studio.next', '1'));
}
