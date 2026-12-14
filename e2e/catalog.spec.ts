import { expect, resetWorkspace, test } from './fixtures';

// One row per seeded catalog account: what its overview must show after the seed scenario.
// Append a row per product, keeping one row per line.
export const catalogAccounts: { label: string; product: string; figure: string }[] = [
  { label: 'Everyday Checking', product: 'Everyday interest-bearing checking account', figure: '1.28' },
  { label: 'Certificate of Deposit', product: 'Certificate of deposit', figure: '8,996.67' },
  { label: 'Goal Saver', product: 'Goal saver', figure: '10,047.11' },
  { label: 'Interest-Only Mortgage', product: 'Interest-only mortgage', figure: '0.00' },
  { label: 'Balloon Mortgage', product: 'Balloon mortgage', figure: '0.00' },
  { label: 'Tracker Mortgage', product: 'Tracker mortgage', figure: '0.00' },
  { label: 'Personal Loan', product: 'Personal loan', figure: '0.00' },
  { label: 'Equipment Lease', product: 'Equipment lease', figure: '0.00' },
  { label: 'Deferred-Interest Financing', product: 'Deferred-interest financing', figure: '0.00' },
  { label: 'Student Loan', product: 'Student loan', figure: '0.00' },
  { label: 'Overdraft', product: 'Overdraft facility', figure: '-$1,016.66' },
  { label: 'Revolving Credit Facility', product: 'Revolving credit facility', figure: '2,500.00' },
  { label: 'Invoice Factoring', product: 'Invoice factoring', figure: '18,500.00' },
  { label: 'Escrow Account', product: 'Escrow account', figure: '100,285.00' },
  { label: 'Treasury Bond', product: 'Treasury bond', figure: '100,000.00' },
  { label: 'Brokerage Margin', product: 'Brokerage margin', figure: '370.00' },
  { label: 'Treasury Sweep', product: 'Treasury sweep', figure: '42,000.00' },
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
