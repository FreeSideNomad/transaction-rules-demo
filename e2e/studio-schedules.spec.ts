import { expect, resetWorkspace, test } from './fixtures';

test.beforeEach(async ({ page }) => {
  await resetWorkspace(page);
});

test('a published revision shows its bound calendars and previews with them', async ({ page }) => {
  await page.goto('#/studio/account-types/calendar-mortgage-v1?section=schedules');
  const card = page.locator('[data-tour^="calendar:"]').first();
  await expect(card).toBeVisible();
  await expect(card).toContainText('Bound: revision');
  await expect(card.getByRole('button', { name: 'View holidays' })).toBeEnabled();
  // The interest schedule names settlement_fixture, which closes Monday 2025-03-17: the date moves to the next business day.
  await page.locator('[data-tour="schedule:interest"]').getByRole('button', { name: 'Details' }).click();
  const preview = page.locator('[data-tour="schedule:interest:preview"]');
  await preview.getByLabel('Preview from').fill('2025-03-17');
  await expect(preview).toContainText('↷ 2025-03-18');
  await expect(preview).not.toContainText('not moved off non-business days');
  // The redemption schedule names none, so the calendar accounts are opened with applies: the presentation preselects branch_fixture,
  // which is closed on 2025-02-17 (bank_fixture, the default, is not) and open on 2025-04-21 (bank_fixture is closed).
  await page.locator('[data-tour="schedule:redemption"]').getByRole('button', { name: 'Details' }).click();
  const redemption = page.locator('[data-tour="schedule:redemption:preview"]');
  await redemption.getByLabel('Preview from').fill('2025-02-17');
  await expect(redemption).toContainText('↷ 2025-02-18');
  await redemption.getByLabel('Preview from').fill('2025-04-21');
  await expect(redemption).toContainText('2025-04-21');
  await expect(redemption).not.toContainText('↷ 2025-04-22');
});
