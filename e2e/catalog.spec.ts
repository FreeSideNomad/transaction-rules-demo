import { expect, resetWorkspace, test } from './fixtures';

// One row per seeded catalog account: what its overview must show after the seed scenario.
// Append a row per product, keeping one row per line.
export const catalogAccounts: { label: string; product: string; figure: string }[] = [
  { label: 'Everyday Checking', product: 'Everyday interest-bearing checking account', figure: '1.28' },
  { label: 'Certificate of Deposit', product: 'Certificate of Deposit', figure: '8,996.67' },
  { label: 'Goal Saver', product: 'Goal Saver', figure: '10,047.11' },
  { label: 'Interest-Only Mortgage', product: 'Interest-Only Mortgage', figure: '0.00' },
  { label: 'Balloon Mortgage', product: 'Balloon Mortgage', figure: '0.00' },
  { label: 'Tracker Mortgage', product: 'Tracker Mortgage', figure: '0.00' },
  { label: 'Personal Loan', product: 'Personal Loan', figure: '0.00' },
  { label: 'Equipment Lease', product: 'Equipment Lease', figure: '0.00' },
  { label: 'Deferred-Interest Financing', product: 'Deferred-Interest Financing', figure: '0.00' },
  { label: 'Student Loan', product: 'Student Loan', figure: '0.00' },
];

test('each catalog account opens on its catalog outcome', async ({ page }) => {
  await resetWorkspace(page);
  for (const account of catalogAccounts) {
    await page.goto('#/accounts');
    await page.getByRole('searchbox', { name: 'Search accounts' }).fill(account.product);
    await page.getByRole('link', { name: 'Open ' + account.label }).click();
    await expect(page.getByRole('heading', { name: account.label, level: 1 })).toBeVisible();
    await expect(page.locator('.metrics').first()).toContainText(account.figure);
  }
});
