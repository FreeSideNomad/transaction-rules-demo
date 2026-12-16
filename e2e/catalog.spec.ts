import { expect, resetWorkspace, test } from './fixtures';

// One row per seeded catalog account. A live account's overview must show its figure after the
// seed scenario. A forecast account (with `instalment`) is checked on its Accounts list row: the
// instalment label, then the exact first instalment, and never a zero amount. Every figure keeps
// its currency sign so a substring cannot match the wrong amount. One row per line.
export const catalogAccounts: { label: string; product: string; figure: string; instalment?: string }[] = [
  { label: 'Everyday Checking', product: 'Everyday interest-bearing checking account', figure: 'USD 13,865.62' },
  { label: 'Certificate of Deposit', product: 'Certificate of deposit', figure: 'USD 9,289.54' },
  { label: 'Goal Saver', product: 'Goal saver', figure: 'USD 14,399.54' },
  { label: 'Interest-Only Mortgage', product: 'Interest-only mortgage', figure: 'USD 3,311.79', instalment: 'Repayment after interest-only' }, // next instalment 2027-01-15
  { label: 'Balloon Mortgage', product: 'Balloon mortgage', figure: 'USD 8,206.18', instalment: 'Monthly payment' }, // next instalment 2027-01-29
  { label: 'Tracker Mortgage', product: 'Tracker mortgage', figure: 'USD 2,463.01', instalment: 'Monthly payment' }, // next instalment 2027-01-29
  { label: 'Personal Loan', product: 'Personal loan', figure: 'USD 1,134.49', instalment: 'Monthly payment' }, // next instalment 2027-01-15
  { label: 'Equipment Lease', product: 'Equipment lease', figure: 'USD 1,027.06', instalment: 'Lease payment' }, // next instalment 2027-01-04
  { label: 'Deferred-Interest Financing', product: 'Deferred-interest financing', figure: 'USD 0.00' }, // paid off: no next instalment, so its position is pinned
  { label: 'Student Loan', product: 'Student loan', figure: 'USD 590.06', instalment: 'Next payment' }, // next instalment 2027-01-04
  { label: 'Overdraft', product: 'Overdraft facility', figure: 'USD -879.42' },
  { label: 'Revolving Credit Facility', product: 'Revolving credit facility', figure: 'USD 14,644.00' },
  { label: 'Invoice Factoring', product: 'Invoice factoring', figure: 'USD 18,500.00' },
  { label: 'Escrow Account', product: 'Escrow account', figure: 'USD 100,000.00' },
  { label: 'Treasury Bond', product: 'Treasury bond', figure: 'USD 100,000.00' },
  { label: 'Brokerage Margin', product: 'Brokerage margin', figure: 'USD 4,813.87' },
  { label: 'Treasury Sweep', product: 'Treasury sweep', figure: 'USD 45,000.00' },
];

test('each catalog account opens on its catalog outcome', async ({ page }) => {
  await resetWorkspace(page);
  for (const account of catalogAccounts) {
    await page.goto('#/accounts');
    await page.getByRole('searchbox', { name: 'Search accounts' }).fill(account.product);
    if (account.instalment) {
      const row = page.getByRole('row').filter({ has: page.getByRole('link', { name: 'Open ' + account.label, exact: true }) });
      await expect(row).toContainText(account.instalment);
      await expect(row).toContainText(account.figure);
      await expect(row).not.toContainText('USD 0.00');
    }
    await page.getByRole('link', { name: 'Open ' + account.label, exact: true }).click();
    await expect(page.getByRole('heading', { name: account.label, level: 1 })).toBeVisible();
    if (!account.instalment) await expect(page.locator('.metrics').first()).toContainText(account.figure);
  }
});
