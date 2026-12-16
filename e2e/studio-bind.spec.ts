import { enableStudioNext, expect, resetWorkspace, test } from './fixtures';

test.beforeEach(async ({ page }) => {
  await enableStudioNext(page);
  await resetWorkspace(page);
});

test('a calendar revision opened for a new Account Type revision is bound in the edit draft', async ({ page }) => {
  // A second revision of the calendar that Calendar mortgage binds.
  await page.goto('#/studio/calendars');
  await page.getByRole('link', { name: 'Bank fixture' }).click();
  const select = page.getByLabel('Year', { exact: true });
  await select.selectOption({ index: 1 });
  await page.getByRole('button', { name: /January 1st/ }).first().click();
  await page.getByRole('button', { name: 'Publish revision' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Bank fixture · revision 2');

  await page.getByRole('link', { name: 'Use in a new Account Type revision' }).first().click();
  await expect(page).toHaveURL(/drafts\/[0-9a-f]+$/);
  await page.getByRole('link', { name: /Schedules/ }).click();
  const card = page.locator('[data-tour="calendar:bank_fixture"]');
  await expect(card).toContainText('Bound: revision 2');
  const revisionOne = await card.getByLabel('Revision of bank_fixture').locator('option', { hasText: 'Revision 1' }).getAttribute('value');

  // Edit a holiday, then ask to bind revision 1 again: declining keeps the edit, accepting drops it.
  await card.locator('[data-tour="calendar:bank_fixture:edit"]').click();
  await card.locator('[data-tour^="calendar:bank_fixture:day:"]').first().click();
  await expect(card).toContainText('edited in this draft');
  await expect.poll(() => page.evaluate(() => localStorage.getItem('studio.drafts.v1')?.includes('calendar_edits":{"bank_fixture"'))).toBe(true);
  const asked: string[] = [];
  page.once('dialog', dialog => { asked.push(dialog.message()); void dialog.dismiss(); });
  await page.goto(`#/studio/account-types/calendar-mortgage-v1/edit?bind=${revisionOne}`);
  await page.getByRole('link', { name: /Schedules/ }).click();
  await expect(card).toContainText('Bound: revision 2');
  await expect(card).toContainText('edited in this draft');
  expect(asked).toHaveLength(1);
  page.once('dialog', dialog => { asked.push(dialog.message()); void dialog.accept(); });
  await page.goto(`#/studio/account-types/calendar-mortgage-v1/edit?bind=${revisionOne}`);
  await page.getByRole('link', { name: /Schedules/ }).click();
  await expect(card).toContainText('Bound: revision 1');
  await expect(card).not.toContainText('edited in this draft');
  expect(asked).toHaveLength(2);
});
