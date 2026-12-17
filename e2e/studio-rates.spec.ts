import { expect, resetWorkspace, test } from './fixtures';

test.beforeEach(async ({ page }) => {
  await resetWorkspace(page);
});

test('an edit draft compares the preview with the revision it was made from', async ({ page }) => {
  await page.goto('#/studio/account-types/tiered-savings-v2/rates');
  const card = page.locator('[data-tour="rate:interest"]');
  const rate = card.locator('[data-tour="rate:interest:tier:1:rate"]');
  await rate.fill('2');
  await rate.press('Enter');
  const preview = card.locator('[data-tour="rate:interest:preview"]');
  await preview.getByLabel('On date').fill('2026-06-01');
  await expect(preview).toContainText('Tier 1 applies: 2% a year');
  await expect(preview).toContainText('Revision 1 on that date: 1.825%');
});
