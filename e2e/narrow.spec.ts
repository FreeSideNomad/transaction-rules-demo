import { expect, resetWorkspace, test } from './fixtures';

test.use({ viewport: { width: 375, height: 812 } });

const pages = [
  { path: '#/accounts', ready: 'Accounts' },
  { path: '#/accounts/tiered-savings', ready: 'Tiered Savings' },
  { path: '#/accounts/fixed-mortgage', ready: 'Fixed Mortgage' },
  { path: '#/accounts/credit-card/terms', ready: 'Revolving card' },
  { path: '#/accounts/new/tiered-savings-v2', ready: 'Open account' },
  { path: '#/studio/account-types', ready: 'Account types' },
  { path: '#/workspace', ready: 'Workspace' },
];

test('pages fit a 375 px screen', async ({ page }) => {
  await resetWorkspace(page);
  for (const { path, ready } of pages) {
    await page.goto(path);
    await expect(page.getByRole('heading', { name: ready, level: 1 })).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow, path).toBeLessThanOrEqual(0);
  }
});

test('account actions stay reachable on a narrow screen', async ({ page }) => {
  await resetWorkspace(page);
  await page.goto('#/accounts/tiered-savings');
  const deposit = page.getByRole('button', { name: 'Deposit', exact: true });
  await deposit.scrollIntoViewIfNeeded();
  await expect(deposit).toBeInViewport();
});

test('an action dialog fits a narrow screen with its buttons in reach', async ({ page }) => {
  await resetWorkspace(page);
  await page.goto('#/accounts/tiered-savings');
  await page.getByRole('button', { name: 'Deposit', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Deposit' });
  await dialog.getByLabel('Amount', { exact: true }).fill('250');
  await dialog.getByRole('button', { name: 'Preview', exact: true }).click();
  await expect(dialog.getByRole('heading', { name: 'Preview' })).toBeVisible();
  const box = await dialog.boundingBox();
  const width = page.viewportSize()!.width;
  expect(box!.x).toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width).toBeLessThanOrEqual(width);
  expect(await dialog.evaluate(node => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(0);
  for (const name of ['Cancel', 'Preview', 'Post']) {
    await expect(dialog.getByRole('button', { name, exact: true })).toBeInViewport();
  }
});
