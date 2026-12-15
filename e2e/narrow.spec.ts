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
