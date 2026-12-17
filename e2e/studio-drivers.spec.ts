import { expect, resetWorkspace, test } from './fixtures';

test.beforeEach(async ({ page }) => {
  await resetWorkspace(page);
});

// Its own journey (c): the drivers make and publish a new lineage (Driven Saver); in the savings journey that copy and its drafts would be unrelated state, and the savings journey's edit draft would be in the drivers' way.
test('duplicate asks for a new lineage name, and the tour drivers perform a whole change through the Studio controls', async ({ page }) => {
  // The Duplicate dialog, by hand, before the drivers make a copy of their own.
  await page.goto('#/studio/account-types');
  await page.locator('[data-tour="studio:duplicate:tiered_savings"]').click();
  let dialog = page.getByRole('dialog', { name: 'Duplicate Tiered savings' });
  await dialog.getByLabel('Name').fill('bonus_saver');
  await dialog.getByLabel('Name').press('Enter');
  await expect(dialog).toBeVisible();
  await expect(page).toHaveURL(/#\/studio\/account-types$/);
  await dialog.getByLabel('Name').fill('tiered_savings');
  await dialog.getByRole('button', { name: 'Duplicate' }).click();
  await expect(dialog.getByText('already exists')).toBeVisible();

  // Two copies with the same label open as drafts and are listed by their names.
  for (const name of ['bonus_saver', 'rainy_day']) {
    if (name !== 'bonus_saver') await page.locator('[data-tour="studio:duplicate:tiered_savings"]').click();
    dialog = page.getByRole('dialog', { name: 'Duplicate Tiered savings' });
    await dialog.getByLabel('Name').fill(name);
    await dialog.getByLabel('Label').fill('Bonus Saver');
    await dialog.getByRole('button', { name: 'Duplicate' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Bonus Saver');
    await expect(page.getByText('Copy of Tiered savings revision 1')).toBeVisible();
    await page.goto('#/studio/account-types');
  }
  const drafts = page.getByRole('region', { name: 'Drafts in this browser' });
  await expect(drafts.getByText('bonus_saver', { exact: true })).toBeVisible();
  await expect(drafts.getByText('rainy_day', { exact: true })).toBeVisible();
  // A draft's name is taken too.
  await page.locator('[data-tour="studio:duplicate:tiered_savings"]').click();
  dialog = page.getByRole('dialog', { name: 'Duplicate Tiered savings' });
  await dialog.getByLabel('Name').fill('bonus_saver');
  await dialog.getByRole('button', { name: 'Duplicate' }).click();
  await expect(dialog.getByText('already exists')).toBeVisible();

  await page.goto('#/studio/account-types');
  await expect(page.locator('[data-tour="studio:duplicate:tiered_savings"]')).toBeVisible();
  expect(await page.evaluate(() => typeof window.__studioDrivers)).toBe('object');

  const id = await page.evaluate(() => window.__studioDrivers!.duplicate('tiered_savings', 'driven_saver', 'Driven Saver'));
  expect(id).toBeTruthy();
  await expect(page).toHaveURL(new RegExp('drafts/' + id));
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Driven Saver');

  await page.evaluate(() => window.__studioDrivers!.openSection('rates'));
  await expect(page.locator('[data-tour="studio:nav:rates"]')).toHaveAttribute('aria-current', 'page');
  await page.evaluate(() => window.__studioDrivers!.addEffectiveDate('interest', '2027-01-01'));
  const card = page.locator('[data-tour="rate:interest"]');
  await expect(card.getByRole('tab', { name: 'From 2027-01-01' })).toHaveAttribute('aria-selected', 'true');
  await page.evaluate(() => window.__studioDrivers!.setRateTier('interest', '2027-01-01', 1, 'rate', '2'));
  await expect(card.locator('[data-tour="rate:interest:tier:1:rate"]')).toHaveValue('2');
  const preview = card.locator('[data-tour="rate:interest:preview"]');
  await preview.getByLabel('On date').fill('2027-03-01');
  await expect(preview).toContainText('Tier 1 applies: 2% a year');

  await page.evaluate(() => window.__studioDrivers!.openSection('rules'));
  await page.evaluate(() => window.__studioDrivers!.setRuleAmount('interest', 'round(account.balance * 0.01 / 365, 10)'));
  const amount = page.locator('[data-tour="rule:interest:amount"]');
  await amount.getByRole('button', { name: 'Show as text' }).click();
  await expect(amount.getByRole('textbox')).toHaveValue('round(account.balance * 0.01 / 365, 10)');

  expect(await page.evaluate(() => window.__studioDrivers!.validate())).toBe('valid');
  await expect(page.locator('[data-tour="studio:draft-state"]')).toContainText('Valid');

  const revision = await page.evaluate(() => window.__studioDrivers!.publish('Driven by the tour'));
  expect(revision).toBeTruthy();
  await expect(page).toHaveURL(/published=1/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Driven Saver');

  await page.evaluate(() => window.__studioDrivers!.openAccount());
  await expect(page).toHaveURL(new RegExp('accounts/new/' + revision));
});

test('compare runs from the draft workspace and the form shows what was run', async ({ page }) => {
  await page.goto('#/studio/account-types/tiered-savings-v2/rates');
  await expect(page.locator('[data-tour="rate:interest"]')).toBeVisible();
  await page.evaluate(() => window.__studioDrivers!.setRateTier('interest', '2026-01-01', 2, 'rate', '4.65'));
  await page.evaluate(() => window.__studioDrivers!.compare({ mode: 'live', opened_on: '2027-01-01', currency: 'USD',
    values: { initial_deposit: '25000', margin_percent: '0' } }, '2027-01-31'));
  await expect(page).toHaveURL(/compare/);
  await expect(page.locator('[data-tour="compare:form"]').getByLabel('Initial deposit')).toHaveValue('25000');
  await expect(page.locator('[data-tour="compare:through"]')).toHaveValue('2027-01-31');
  await expect(page.locator('[data-tour="compare:diff"]')).toContainText('4.65');
});
