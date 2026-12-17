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

test('a half-typed tier is marked in its cell, counted once and listed in the draft bar', async ({ page }) => {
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
  await bar.getByRole('button', { name: '1 problem' }).click();
  await expect(page.getByLabel('Problems')).toContainText('tier 1');
});

// Its own journey (c): it changes tier 1 and the effective dates, which the savings publish journey would then publish; it also reloads.
test('a half-typed tier survives a change of section and a reload, and keeps counting meanwhile; removing an effective date asks first and the last one stays', async ({ page }) => {
  await page.goto('#/studio/account-types/tiered-savings-v2/rates');
  const rate = page.locator('[data-tour="rate:interest:tier:1:rate"]');
  await rate.fill('abc');
  await rate.press('Enter');
  await expect(page.locator('[data-tour="studio:nav:rates"]')).toContainText('1 problem');
  await page.locator('[data-tour="studio:nav:overview"]').click();
  await expect(page.locator('[data-tour="rate:interest"]')).toHaveCount(0);
  await expect(page.locator('[data-tour="studio:nav:rates"]')).toContainText('1 problem');
  await expect(page.getByRole('region', { name: 'Draft actions' }).getByRole('button', { name: '1 problem' })).toBeVisible();
  await page.locator('[data-tour="studio:nav:rates"]').click();
  await expect(rate).toHaveValue('abc');
  await expect(rate).toHaveAttribute('aria-invalid', 'true');
  await expect.poll(() => page.evaluate(() => localStorage.getItem('studio.drafts.v1')?.includes('typed_rates'))).toBe(true);
  // The catalog counts the unfinished row too.
  await page.goto('#/studio/account-types');
  await expect(page.locator('.catalog-draft')).toContainText('1 problem');
  await page.goBack();
  await page.reload();
  await expect(rate).toHaveValue('abc');
  await expect(page.locator('[data-tour="studio:nav:rates"]')).toContainText('1 problem');
  // Once the row is sound again nothing is left to count.
  await rate.fill('2');
  await rate.press('Enter');
  await expect(page.locator('[data-tour="studio:nav:rates"]')).not.toContainText('problem');
  await expect.poll(() => page.evaluate(() => localStorage.getItem('studio.drafts.v1')?.includes('typed_rates'))).toBe(false);
  // Removing an effective date asks first, and the last one stays.
  const card = page.locator('[data-tour="rate:interest"]');
  await expect(card.getByRole('button', { name: 'Remove effective date' })).toBeDisabled();
  await card.getByRole('button', { name: 'Add effective date' }).click();
  await card.getByLabel('Effective from').fill('2027-01-01');
  await card.getByLabel('Effective from').press('Enter');
  page.once('dialog', dialog => void dialog.dismiss());
  await card.getByRole('button', { name: 'Remove effective date' }).click();
  await expect(card.getByRole('tab', { name: 'From 2027-01-01' })).toBeVisible();
  page.once('dialog', dialog => void dialog.accept());
  await card.getByRole('button', { name: 'Remove effective date' }).click();
  await expect(card.getByRole('tab', { name: 'From 2027-01-01' })).toHaveCount(0);
});
