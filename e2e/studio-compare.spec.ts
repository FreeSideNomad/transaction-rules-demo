import { expect, resetWorkspace, test } from './fixtures';

test.beforeEach(async ({ page }) => {
  await resetWorkspace(page);
});

test('a draft compares with its base on the same inputs', async ({ page }) => {
  await page.goto('#/studio/account-types/tiered-savings-v2/rates');
  const rate = page.locator('[data-tour="rate:interest:tier:2:rate"]');
  await rate.fill('4.65'); await rate.press('Enter');
  await page.locator('[data-tour="studio:compare"]').click();
  await page.locator('[data-tour="compare:form"]').getByLabel('Initial deposit').fill('25000');
  await page.locator('[data-tour="compare:through"]').fill('2027-01-31');
  await page.locator('[data-tour="compare:run"]').click();
  await expect(page.locator('[data-tour="compare:diff"]')).toContainText('4.65');
  await expect(page.locator('[data-tour="compare:side:right"]')).toContainText('Draft');
});

test('two revisions compare by URL', async ({ page }) => {
  const first = 'tiered-savings-v2';
  const base = await page.evaluate(async revision => (await window.__getApi!('account-type-revisions/' + revision)).body as any, first);
  const configuration = structuredClone(base.configuration);
  configuration.rates[0].tiers['2026-01-01'][1].rate = '0.0465';
  const posted = await page.evaluate(([c, from]) => window.__postApi!('account-type-revisions', { configuration: c, base_revision: from }), [configuration, first]);
  expect(posted.status).toBe(201);
  const second = (posted.body as any).product_revision as string;
  await page.goto(`#/studio/compare?left=${first}&right=${second}`);
  await page.locator('[data-tour="compare:form"]').getByLabel('Initial deposit').fill('25000');
  await page.locator('[data-tour="compare:through"]').fill('2027-01-31');
  await page.locator('[data-tour="compare:run"]').click();
  await expect(page.locator('[data-tour="compare:diff"]')).toContainText('4.65');
  await expect(page.locator('[data-tour="compare:side:left"]')).toContainText('Revision 1');
  await expect(page.locator('[data-tour="compare:side:right"]')).toContainText('Revision 2');
});

test('a side that cannot load shows its error and the other side still renders', async ({ page }) => {
  await page.goto('#/studio/compare?left=tiered-savings-v2&right=nope');
  await expect(page.locator('[data-tour="compare:side:right"]')).toContainText('That revision is unavailable.');
  await expect(page.locator('[data-tour="compare:side:left"]')).toContainText('Revision 1');
  await expect(page.locator('[data-tour="compare:form"]')).toBeVisible();
  await expect(page.locator('[data-tour="compare:diff"]')).toBeVisible();
  await page.locator('[data-tour="compare:form"]').getByLabel('Initial deposit').fill('25000');
  await page.locator('[data-tour="compare:run"]').click();
  await expect(page.getByRole('alert').filter({ hasText: 'cannot be run' })).toBeVisible();
});

test('each side shows its payment amounts even when they are equal, and a new run date clears the result', async ({ page }) => {
  await page.goto('#/studio/account-types/fixed-mortgage-v1/edit');
  await expect(page).toHaveURL(/drafts\//);
  await page.locator('[data-tour="studio:compare"]').click();
  const form = page.locator('[data-tour="compare:form"]');
  await form.getByLabel('Opening date').fill('2027-01-01');
  await form.getByLabel('Loan amount').fill('200000');
  await page.locator('[data-tour="compare:through"]').fill('2027-02-01');
  await page.locator('[data-tour="compare:run"]').click();
  // An unchanged draft: the payments are the same on both sides, so there is no difference to list, but the amounts are shown.
  for (const side of ['left', 'right']) {
    const payments = page.locator(`[data-tour="compare:side:${side}"]`).getByRole('list', { name: 'Payments' });
    await expect(payments).toContainText('Next payment');
    await expect(payments).toContainText('Total of payments');
    await expect(payments).toContainText(/\d/);
  }
  // The result belongs to the inputs it was run with: changing the date discards it.
  await page.locator('[data-tour="compare:through"]').fill('2027-03-01');
  await expect(page.getByRole('list', { name: 'Payments' })).toHaveCount(0);
});
