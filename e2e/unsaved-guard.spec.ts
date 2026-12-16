import type { Page } from '@playwright/test';
import { expect, resetWorkspace, test } from './fixtures';

test.beforeEach(({ page }) => resetWorkspace(page));

const message = 'You have unsaved edits. Leave and discard them?';

// Records every dialog and answers it; `answer` decides whether a question is accepted.
function dialogs(page: Page) {
  const seen = { asked: [] as string[], answer: false };
  page.on('dialog', dialog => {
    seen.asked.push(dialog.type() === 'beforeunload' ? 'beforeunload' : dialog.message());
    void (seen.answer ? dialog.accept() : dialog.dismiss());
  });
  return seen;
}
const nav = (page: Page, name: string) => page.getByRole('navigation', { name: 'Workspace navigation' }).getByRole('link', { name });
const heading = (page: Page) => page.getByRole('heading', { level: 1 });

// Clicked through, so there is an in-app entry behind the editor.
async function openEditor(page: Page) {
  await page.goto('#/studio/account-types');
  // A hash change keeps the accounts list up for a moment, and it lists two Tiered savings
  // accounts; wait for the Account Types page before choosing one.
  await expect(heading(page)).toHaveText('Account types');
  await page.getByRole('link', { name: 'Tiered savings' }).click();
  await page.getByRole('link', { name: 'Edit as new revision' }).click();
  await expect(page.getByRole('textbox', { name: 'Account Type name' })).toBeVisible();
}

test('a sidebar link asks: declined keeps the URL and the draft, accepted leaves', async ({ page }) => {
  const seen = dialogs(page);
  await openEditor(page);
  await page.getByRole('button', { name: 'Add position' }).click();
  await nav(page, 'Account types').click();
  await expect.poll(() => seen.asked).toEqual([message]);
  await expect(page).toHaveURL(/tiered-savings-v2\/edit$/);
  await expect(page.getByRole('button', { name: 'Rename position position1' })).toBeVisible();
  seen.answer = true;
  await nav(page, 'Account types').click();
  await expect(heading(page)).toHaveText('Account types');
  await expect(page).toHaveURL(/studio\/account-types$/);
  expect(seen.asked.length).toBe(2);
});

test('Back asks: declined keeps the URL and the draft, accepted goes back', async ({ page }) => {
  const seen = dialogs(page);
  await openEditor(page);
  await page.getByRole('textbox', { name: 'Note' }).fill('Why this revision');
  await page.goBack();
  await expect.poll(() => seen.asked).toEqual([message]);
  await expect(page).toHaveURL(/tiered-savings-v2\/edit$/);
  await expect(page.getByRole('textbox', { name: 'Note' })).toHaveValue('Why this revision');
  seen.answer = true;
  await page.goBack();
  await expect(heading(page)).toHaveText('Tiered savings · revision 1');
  await expect(page).toHaveURL(/account-types\/tiered-savings-v2$/);
  expect(seen.asked.length).toBe(2);
  // The history is intact: Forward returns to a fresh editor, and nothing asks.
  await page.goForward();
  await expect(heading(page)).toHaveText('Edit Account Type');
  await expect(page.getByRole('textbox', { name: 'Note' })).toHaveValue('');
  expect(seen.asked.length).toBe(2);
});

test('clean editors ask nothing', async ({ page }) => {
  const seen = dialogs(page);
  await openEditor(page);
  await nav(page, 'Account types').click();
  await expect(heading(page)).toHaveText('Account types');
  await page.goto('#/studio/account-types/new');
  await expect(heading(page)).toHaveText('New Account Type');
  await page.reload();
  await expect(heading(page)).toHaveText('New Account Type');
  await nav(page, 'Calendars').click();
  await page.getByRole('link', { name: 'Bank fixture' }).click();
  await expect(heading(page)).toHaveText('Bank fixture · revision 1');
  await nav(page, 'Calendars').click();
  await expect(heading(page)).toHaveText('Calendars');
  await page.goto('#/studio/account-types/tiered-savings-v2/rates');
  await expect(heading(page)).toHaveText('Rates · Tiered savings revision 1');
  await nav(page, 'Account types').click();
  await expect(heading(page)).toHaveText('Account types');
  expect(seen.asked).toEqual([]);
});

test('a new Account Type with edits asks', async ({ page }) => {
  const seen = dialogs(page);
  await page.goto('#/studio/account-types/new');
  await page.getByRole('textbox', { name: 'Account Type name' }).fill('gold-saver');
  await nav(page, 'Account types').click();
  await expect.poll(() => seen.asked).toEqual([message]);
  await expect(page.getByRole('textbox', { name: 'Account Type name' })).toHaveValue('gold-saver');
});

test('a dirty calendar asks, and publishing it does not', async ({ page }) => {
  const seen = dialogs(page);
  await page.goto('#/studio/calendars');
  await page.getByRole('link', { name: 'Bank fixture' }).click();
  await page.getByLabel('Year', { exact: true }).selectOption('2025');
  await page.getByRole('button', { name: /January 2nd, 2025/ }).click();
  await nav(page, 'Account types').click();
  await expect.poll(() => seen.asked).toEqual([message]);
  await expect(page.getByLabel('Description for 2025-01-02')).toBeVisible();
  await page.getByLabel('Description for 2025-01-02').fill('Studio holiday');
  await page.getByRole('button', { name: 'Publish revision' }).click();
  await expect(heading(page)).toHaveText('Bank fixture · revision 2');
  expect(seen.asked.length).toBe(1);
});

test('a dirty rate grid asks, and publishing it does not', async ({ page }) => {
  const seen = dialogs(page);
  await page.goto('#/studio/account-types/tiered-savings-v2/rates');
  const rate = page.getByLabel('Rate (%) tier 2, 2026-01-01, interest');
  await rate.fill('4');
  await nav(page, 'Account types').click();
  await expect.poll(() => seen.asked).toEqual([message]);
  await expect(rate).toHaveValue('4');
  await page.getByRole('button', { name: 'Publish revision' }).click();
  await expect(heading(page)).toHaveText('Tiered savings · revision 2');
  expect(seen.asked.length).toBe(1);
});

test('publishing an Account Type does not ask', async ({ page }) => {
  const seen = dialogs(page);
  await openEditor(page);
  await page.getByRole('textbox', { name: 'Note' }).fill('Why this revision');
  await page.getByRole('button', { name: 'Publish revision' }).click();
  await expect(heading(page)).toHaveText('Tiered savings · revision 2');
  expect(seen.asked).toEqual([]);
});

test('reloading a dirty draft raises the browser warning', async ({ page }) => {
  const seen = dialogs(page);
  await openEditor(page);
  // A click, not only a fill: the browser warns only after the user has interacted with the page.
  await page.getByRole('button', { name: 'Add position' }).click();
  seen.answer = true;
  await page.reload();
  await expect.poll(() => seen.asked).toEqual(['beforeunload']);
});

// Traversals that arrive while the guard's own step back has not landed yet.
async function expectOneQuestionAndDraft(page: Page, seen: ReturnType<typeof dialogs>) {
  await expect.poll(() => seen.asked).toEqual([message]);
  // Long enough for a second question or an overshooting step to show.
  await page.waitForTimeout(1000);
  expect(seen.asked).toEqual([message]);
  await expect(page).toHaveURL(/tiered-savings-v2\/edit$/);
  await expect(page.getByRole('textbox', { name: 'Note' })).toHaveValue('Why this revision');
}

test('two Backs at once ask once and keep the draft', async ({ page }) => {
  const seen = dialogs(page);
  await openEditor(page);
  await page.getByRole('textbox', { name: 'Note' }).fill('Why this revision');
  await page.evaluate(() => { history.back(); history.back(); });
  await expectOneQuestionAndDraft(page, seen);
  seen.answer = true;
  await page.goBack();
  await expect(heading(page)).toHaveText('Tiered savings · revision 1');
});

test('two Backs at once, with entries ahead, ask once and keep the draft', async ({ page }) => {
  const seen = dialogs(page);
  await openEditor(page);
  await nav(page, 'Calendars').click();
  await page.getByRole('link', { name: 'Bank fixture' }).click();
  await expect(heading(page)).toHaveText('Bank fixture · revision 1');
  await page.goBack();
  await expect(heading(page)).toHaveText('Calendars');
  await page.goBack();
  await page.getByRole('textbox', { name: 'Note' }).fill('Why this revision');
  await page.evaluate(() => { history.back(); history.back(); });
  await expectOneQuestionAndDraft(page, seen);
});

// The Back may run only once the question about the link is answered: Firefox delivers that
// hashchange before the timer, and then lands the guard's step back and the Back one after the
// other. The Back is then a second attempt to leave and is asked about too. Either way nothing
// overshoots and the draft stays.
test('a link then Back straight away ends on the editor with the draft', async ({ page }) => {
  const seen = dialogs(page);
  await openEditor(page);
  await page.getByRole('textbox', { name: 'Note' }).fill('Why this revision');
  await page.evaluate(() => { location.hash = '#/accounts'; setTimeout(() => history.back(), 0); });
  await expect.poll(() => seen.asked.length).toBeGreaterThan(0);
  // Long enough for a further question or an overshooting step to show.
  await page.waitForTimeout(1000);
  expect(seen.asked.length).toBeLessThanOrEqual(2);
  expect(new Set(seen.asked)).toEqual(new Set([message]));
  await expect(page).toHaveURL(/tiered-savings-v2\/edit$/);
  await expect(page.getByRole('textbox', { name: 'Note' })).toHaveValue('Why this revision');
  await expect(heading(page)).toHaveText('Edit Account Type');
});

test('Forward asks: declined keeps the URL and the draft', async ({ page }) => {
  const seen = dialogs(page);
  await openEditor(page);
  // Leaves an entry ahead of the editor.
  await nav(page, 'Calendars').click();
  await expect(heading(page)).toHaveText('Calendars');
  await page.goBack();
  await page.getByRole('textbox', { name: 'Note' }).fill('Why this revision');
  await page.goForward();
  await expectOneQuestionAndDraft(page, seen);
  seen.answer = true;
  await page.goForward();
  await expect(heading(page)).toHaveText('Calendars');
});

test('a page going into the back-forward cache no longer warns, so restoring can reload it', async ({ page }) => {
  const seen = dialogs(page);
  await openEditor(page);
  await page.getByRole('button', { name: 'Add position' }).click();
  // Accepted, so that a warning fails the assertion rather than holding the reload forever.
  seen.answer = true;
  await page.evaluate(() => { dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true })); });
  await page.reload();
  await expect(page.getByRole('textbox', { name: 'Account Type name' })).toBeVisible();
  expect(seen.asked).toEqual([]);
});
