import { expect, resetWorkspace, test } from './fixtures';

test.beforeEach(async ({ page }) => {
  await resetWorkspace(page);
});

test('a calendar holiday is toggled by the tour, compared and published', async ({ page }) => {
  await page.goto('#/studio/account-types');
  await expect(page.locator('[data-tour="studio:duplicate:calendar_mortgage"]')).toBeVisible();
  const id = await page.evaluate(() => window.__studioDrivers!.duplicate('calendar_mortgage', 'holiday_mortgage', 'Holiday Mortgage'));
  await expect(page).toHaveURL(new RegExp('drafts/' + id));

  await page.evaluate(() => window.__studioDrivers!.openSection('schedules'));
  await expect(page.locator('[data-tour="calendar:settlement_fixture"]')).toBeVisible();
  await page.evaluate(() => window.__studioDrivers!.toggleHoliday('settlement_fixture', '2026-02-16'));
  await expect(page.locator('[data-tour="calendar:settlement_fixture"]')).toContainText('edited in this draft');
  await expect(page.locator('[data-tour="calendar:settlement_fixture:day:2026-02-16"]')).toBeVisible();

  expect(await page.evaluate(() => window.__studioDrivers!.validate())).toBe('valid');
  await page.evaluate(() => window.__studioDrivers!.compare({ mode: 'live', opened_on: '2026-01-15', currency: 'USD',
    values: { loan_amount: '500000', term_years: '30' } }, '2026-03-31'));
  await expect(page.locator('[data-tour="compare:diff"]')).toBeVisible();
  await expect(page.locator('[data-tour="compare:diff"]')).toContainText('Holidays 2026-02-16');

  await page.goto('#/studio/drafts/' + id);
  const revision = await page.evaluate(() => window.__studioDrivers!.publish('Tour holiday'));
  expect(revision).toBeTruthy();
  await expect(page).toHaveURL(/published=1/);
});
