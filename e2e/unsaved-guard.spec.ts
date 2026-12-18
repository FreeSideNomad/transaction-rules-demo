import type { Page } from '@playwright/test';
import { expect, resetWorkspace, savingsLink, storedDrafts, test } from './fixtures';

test.beforeEach(({ page }) => resetWorkspace(page));

// Drafts are saved in this browser as they are edited, so leaving a draft by any route never asks: the Studio has no
// "unsaved edits" question any more, and what it kept is what the old guard asked about. Every dialog is recorded and
// dismissed; a test that sees one has failed.
function dialogs(page: Page) {
  const asked: string[] = [];
  page.on('dialog', dialog => {
    asked.push(dialog.type() === 'beforeunload' ? 'beforeunload' : dialog.message());
    void dialog.dismiss();
  });
  return asked;
}
const nav = (page: Page, name: string) => page.getByRole('navigation', { name: 'Workspace navigation' }).getByRole('link', { name });
const heading = (page: Page) => page.getByRole('heading', { level: 1 });
const drafts = (page: Page) => page.getByRole('region', { name: 'Drafts in this browser' });
const added = (page: Page) => page.getByRole('button', { name: 'Rename position1' });

// Clicked through, so there is an in-app entry behind the draft.
async function openEditor(page: Page) {
  await page.goto('#/studio/account-types');
  await expect(heading(page)).toHaveText('Account types');
  await page.locator('[data-tour="studio:edit:tiered_savings"]').click();
  await expect(page).toHaveURL(/#\/studio\/drafts\/[0-9a-f]+$/);
  await expect(page.locator('[data-tour="studio:draft-state"]')).toBeVisible();
}
/** Adds a position, which is an edit nothing else does, and waits until the browser holds it. */
async function edit(page: Page) {
  await page.getByRole('button', { name: 'Add position' }).click();
  await expect(added(page)).toBeVisible();
  await expect.poll(() => storedDrafts(page)).toContain('position1');
}

test('leaving a draft by every route asks nothing and keeps its edits', async ({ page: first }) => {
  const askedFirst = dialogs(first);
  let page = first;
  const sections = () => page.getByRole('navigation', { name: 'Draft sections' });
  const rate = page.locator('[data-tour="rate:interest:tier:2:rate"]');

  // A changed rate is kept when the draft is left, and publishing it asks nothing and removes the draft.
  await page.goto('#/studio/account-types/tiered-savings-v2/rates');
  await rate.fill('4');
  await rate.press('Enter');
  await expect.poll(() => storedDrafts(page)).toContain('"rate":"0.04"');
  await nav(page, 'Account types').click();
  await expect(heading(page)).toHaveText('Account types');
  await page.goto('#/studio/account-types/tiered-savings-v2/rates');
  await expect(rate).toHaveValue('4');
  await page.locator('[data-tour="studio:publish"]').click();
  await page.getByRole('dialog').locator('[data-tour="studio:publish-confirm"]').click();
  await expect(page.getByText('Revision 2', { exact: true })).toBeVisible();
  await nav(page, 'Account types').click();
  await expect(drafts(page)).toHaveCount(0);
  expect(askedFirst).toEqual([]);

  // A fresh page, so the history below is just the entry page, the catalog and the draft.
  const context = page.context();
  await page.close();
  page = await context.newPage();
  const asked = dialogs(page);
  await page.goto('');
  await expect(savingsLink(page).first()).toBeVisible();

  // Leaving a freshly opened draft with no edit asks nothing, and Back returns to it.
  await openEditor(page);
  await nav(page, 'Account types').click();
  await expect(heading(page)).toHaveText('Account types');
  await page.goBack();
  await expect(page).toHaveURL(/#\/studio\/drafts\/[0-9a-f]+$/);
  await edit(page);

  // Traversals that arrive together must not overshoot, ask, or lose the draft.
  // Two Backs at once end on an earlier page without a question, and the draft is kept.
  await page.evaluate(() => { history.back(); history.back(); });
  // WebKit runs only one of two traversals queued in the same task; the others run both. Either way the draft is left.
  await expect(page).not.toHaveURL(/studio\/drafts\//);
  await page.waitForTimeout(500);
  await page.goto('#/studio/account-types');
  await drafts(page).getByRole('link', { name: 'Tiered savings' }).click();
  await expect(added(page)).toBeVisible();

  // A link then Back straight away ends on the draft, with the edit.
  await page.evaluate(() => { location.hash = '#/accounts'; setTimeout(() => history.back(), 0); });
  await expect(page).toHaveURL(/#\/studio\/drafts\/[0-9a-f]+$/);
  await page.waitForTimeout(500);
  await expect(added(page)).toBeVisible();

  // A sidebar link leaves a draft with edits, and the draft is kept.
  await nav(page, 'Account types').click();
  await expect(heading(page)).toHaveText('Account types');
  await expect(page).toHaveURL(/studio\/account-types$/);
  await expect(drafts(page).getByRole('link', { name: 'Tiered savings' })).toBeVisible();
  await page.getByRole('link', { name: 'Continue draft' }).click();
  await expect(added(page)).toBeVisible();

  // Back and Forward leave a draft with edits, and it is kept.
  await page.goBack();
  await expect(heading(page)).toHaveText('Account types');
  await expect(page).toHaveURL(/studio\/account-types$/);
  await page.goForward();
  await expect(page).toHaveURL(/#\/studio\/drafts\//);
  await expect(added(page)).toBeVisible();

  // An edit moves from one section to another and back without being lost.
  await sections().getByRole('link', { name: /Rates/ }).click();
  await sections().getByRole('link', { name: /Overview/ }).click();
  await expect(added(page)).toBeVisible();

  // Reloading a draft with edits raises no browser warning and keeps the edit.
  await page.reload();
  await expect(added(page)).toBeVisible();

  // A new Account Type with a name is kept and found again in the catalog.
  await page.goto('#/studio/account-types/new');
  const name = page.getByLabel('Name', { exact: true });
  await name.fill('gold-saver');
  await name.press('Tab');
  await expect.poll(() => storedDrafts(page)).toContain('gold-saver');
  await nav(page, 'Account types').click();
  await expect(drafts(page)).toContainText('gold-saver');
  await drafts(page).getByRole('link', { name: /gold-saver/ }).first().click();
  await expect(page.getByLabel('Name', { exact: true })).toHaveValue('gold-saver');

  // A holiday changed in a draft is kept when the draft is left and opened again.
  await page.goto('#/studio/account-types/calendar-mortgage-v1/edit');
  await expect(page).toHaveURL(/#\/studio\/drafts\/[0-9a-f]+$/);
  await sections().getByRole('link', { name: /Schedules/ }).click();
  const card = page.locator('[data-tour="calendar:bank_fixture"]');
  await card.locator('[data-tour="calendar:bank_fixture:edit"]').click();
  await page.getByLabel('Month').selectOption('2026-06');
  await page.locator('[data-tour="calendar:bank_fixture:day:2026-06-15"]').click();
  await page.locator('[data-tour="studio:panel:close"]').click();
  await expect(card).toContainText('edited in this draft');
  await expect.poll(() => storedDrafts(page)).toContain('"calendar_edits":{"bank_fixture"');
  await nav(page, 'Account types').click();
  await expect(heading(page)).toHaveText('Account types');
  await page.goto('#/studio/account-types/calendar-mortgage-v1/edit');
  await sections().getByRole('link', { name: /Schedules/ }).click();
  await expect(page.locator('[data-tour="calendar:bank_fixture"]')).toContainText('edited in this draft');

  // Pages with nothing to keep ask nothing either.
  await page.goto('#/studio/account-types/new');
  await page.reload();
  await expect(heading(page)).toHaveText('New Account Type');
  await nav(page, 'Calendars').click();
  await page.getByRole('link', { name: 'Bank fixture' }).click();
  await expect(heading(page)).toHaveText('Bank fixture · revision 1');
  await nav(page, 'Calendars').click();
  await expect(heading(page)).toHaveText('Calendars');
  await page.goto('#/studio/account-types/tiered-savings-v2?section=rates');
  await expect(page.locator('[data-tour="rate:interest:preview"]')).toBeVisible();
  await nav(page, 'Account types').click();
  await expect(heading(page)).toHaveText('Account types');

  expect(asked).toEqual([]);
});

test('a page going into the back-forward cache leaves nothing to warn about, so restoring can reload it', async ({ page }) => {
  const asked = dialogs(page);
  await openEditor(page);
  await edit(page);
  await page.evaluate(() => { dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true })); });
  await page.reload();
  await expect(added(page)).toBeVisible();
  expect(asked).toEqual([]);
});
