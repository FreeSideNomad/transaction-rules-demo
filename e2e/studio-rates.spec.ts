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

test('a half-typed tier is marked in its cell, counted once, listed in the draft bar and holds Publish back, and an open-ended top tier is reported in place', async ({ page }) => {
  await page.goto('#/studio/account-types/tiered-savings-v2/rates');
  const card = page.locator('[data-tour="rate:interest"]');
  const rate = card.locator('[data-tour="rate:interest:tier:1:rate"]');
  await rate.fill('abc');
  await rate.press('Enter');
  await expect(rate).toHaveAttribute('aria-invalid', 'true');
  await expect(card.locator('[data-tour="rate:interest:tier:2:rate"]')).not.toHaveAttribute('aria-invalid', 'true');
  const bar = page.getByRole('region', { name: 'Draft actions' });
  await expect(bar.getByRole('button', { name: '1 problem' })).toBeVisible();
  await expect(bar.locator('[data-tour="studio:draft-state"]')).not.toHaveText('Valid');
  await expect(page.locator('[data-tour="studio:nav:rates"]')).toContainText('1 problem');
  await expect(card.getByRole('alert')).toContainText('Enter a number.');
  await expect(page.locator('[data-tour="studio:publish"]')).toBeDisabled();
  await bar.getByRole('button', { name: '1 problem' }).click();
  await expect(page.getByLabel('Problems')).toContainText('tier 1');
  // An open-ended top tier is reported in place too.
  await page.keyboard.press('Escape');
  await card.locator('[data-tour="rate:interest:tier:2:to"]').fill('');
  await card.locator('[data-tour="rate:interest:tier:2:to"]').press('Enter');
  await expect(card.getByRole('alert')).toContainText('tier 2');
});
