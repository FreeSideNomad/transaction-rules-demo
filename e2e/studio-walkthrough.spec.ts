import { expect, resetWorkspace, test } from './fixtures';

test.beforeEach(async ({ page }) => {
  await resetWorkspace(page);
});

// The drivers are what a guided tour calls; each goes through the same state setters as the Studio's own controls.
test('the Studio tour path works through drivers and every anchor it names exists', async ({ page }) => {
  await page.goto('#/studio/account-types');
  const anchors = ['studio:new', 'studio:duplicate:tiered_savings'];
  for (const anchor of anchors) await expect(page.locator(`[data-tour="${anchor}"]`)).toBeVisible();

  const id = await page.evaluate(() => window.__studioDrivers!.duplicate('tiered_savings', 'bonus_saver', 'Bonus Saver'));
  expect(id).toMatch(/^[0-9a-f]+$/);
  await expect(page).toHaveURL(new RegExp('drafts/' + id));
  await expect(page.locator('[data-tour="studio:draft-state"]')).toBeVisible();

  await page.evaluate(() => window.__studioDrivers!.openSection('rates'));
  await expect(page.locator('[data-tour="studio:nav:rates"]')).toHaveAttribute('aria-current', 'page');
  await expect(page.locator('[data-tour="rate:interest:tier:1:rate"]')).toBeVisible();
  await page.evaluate(() => window.__studioDrivers!.setRateTier('interest', '2026-01-01', 1, 'rate', '2'));
  await expect(page.locator('[data-tour="rate:interest:tier:1:rate"]')).toHaveValue('2');

  await page.evaluate(() => window.__studioDrivers!.openSection('rules'));
  await page.evaluate(() => window.__studioDrivers!.setRuleAmount('interest', 'round(account.balance * 0.02 / 365, 10)'));
  await expect(page.locator('[data-tour="rule:interest:amount"]')).toBeVisible();

  expect(await page.evaluate(() => window.__studioDrivers!.validate())).toBe('valid');
  await expect(page.locator('[data-tour="studio:draft-state"]')).toContainText('Valid');

  // The savings form, as the compare page asks for it.
  await page.evaluate(() => window.__studioDrivers!.compare({ mode: 'live', opened_on: '2027-01-01', currency: 'USD',
    values: { initial_deposit: '25000', margin_percent: '0' } }, '2027-01-31'));
  await expect(page).toHaveURL(/compare/);
  for (const anchor of ['compare:form', 'compare:through', 'compare:diff']) await expect(page.locator(`[data-tour="${anchor}"]`)).toBeVisible();

  // Compare leaves the workspace; the draft is still there to publish.
  await page.goto('#/studio/drafts/' + id);
  const revision = await page.evaluate(() => window.__studioDrivers!.publish('Tour'));
  expect(revision).toBeTruthy();
  await expect(page.locator('[data-tour="studio:open-account"]')).toBeVisible();
  await page.evaluate(() => window.__studioDrivers!.openAccount());
  await expect(page).toHaveURL(new RegExp('accounts/new/' + revision));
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
  await expect(page.locator('[data-tour="compare:diff"]')).toContainText('/configuration/calendars/settlement_fixture/holidays/2026-02-16');

  await page.goto('#/studio/drafts/' + id);
  const revision = await page.evaluate(() => window.__studioDrivers!.publish('Tour holiday'));
  expect(revision).toBeTruthy();
  await expect(page).toHaveURL(/published=1/);
});
