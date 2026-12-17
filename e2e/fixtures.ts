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
    __getApi?: (path: string) => Promise<{ status: number; body: { record: { revision: number } } }>;
    __postApi?: (path: string, body: unknown, headers?: Record<string, string>) => Promise<{ status: number; body: unknown }>;
  }
}

export const savingsLink = (page: Page) => page.getByRole('link', { name: 'Open Tiered Savings', exact: true });
/** Turns the account overview charts on (they are off by default; see src/lib/features.ts) for every page load. */
export async function enableCharts(page: Page) {
  await page.addInitScript(() => localStorage.setItem('feature.charts', '1'));
}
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
