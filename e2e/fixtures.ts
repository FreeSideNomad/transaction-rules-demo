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
    __resetWorkspace?: () => Promise<number>;
    __postApi?: (path: string, body: unknown, headers?: Record<string, string>) => Promise<{ status: number; body: unknown }>;
  }
}

export const savingsLink = (page: Page) => page.getByRole('link', { name: 'Open Tiered Savings' });
export const panel = (page: Page, heading: string) =>
  page.locator('section.panel').filter({ has: page.getByRole('heading', { name: heading, exact: true }) });

// Restore the seed data through the app's own transport, then start from a fresh page.
export async function resetWorkspace(page: Page) {
  await page.goto('');
  await expect(savingsLink(page)).toBeVisible();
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
