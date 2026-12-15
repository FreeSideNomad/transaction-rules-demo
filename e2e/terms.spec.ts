import { expect, panel, resetWorkspace, test } from './fixtures';

test.beforeEach(({ page }) => resetWorkspace(page));

test('the Terms tab has headed sections and rules grouped by kind with counts', async ({ page }) => {
  await page.goto('#/accounts/credit-card/terms');
  const terms = panel(page, 'Account terms');
  for (const name of ['Account properties', 'Resolved rules', 'Effective rates']) {
    await expect(terms.getByRole('heading', { name, level: 3 })).toBeVisible();
  }
  for (const name of [/^Schedules \(\d+\)$/, /^Scheduled transactions \(\d+\)$/, /^Triggers \(\d+\)$/, /^Rates \(\d+\)$/]) {
    await expect(terms.getByRole('heading', { name, level: 4 })).toBeVisible();
  }
  // Counts add up to the rows listed under Resolved rules.
  const rules = terms.locator('section.term-section').filter({ has: page.getByRole('heading', { name: 'Resolved rules' }) });
  const headings = await rules.getByRole('heading', { level: 4 }).allTextContents();
  const total = headings.reduce((sum, text) => sum + Number(/\((\d+)\)/.exec(text)![1]), 0);
  await expect(rules.locator('.term-row')).toHaveCount(total);
  await expect(rules.locator('.term-row').first().locator('.term-badge')).toHaveText('Product');
  // No "A · B · C" lines remain in the rules.
  await expect(rules.getByText(' · ')).toHaveCount(0);

  // A property row still expands to its timeline.
  const limit = terms.locator('details').filter({ hasText: 'Credit limit' });
  const marker = await limit.locator('summary').evaluate(el => getComputedStyle(el, '::before').content);
  expect(marker).not.toBe('none');
  await limit.locator('summary').click();
  await expect(limit.locator('.term-row').first()).toContainText('2026-');
});
