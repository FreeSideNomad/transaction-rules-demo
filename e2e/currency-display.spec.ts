import type { Page } from '@playwright/test';
import { expect, panel, resetWorkspace, test } from './fixtures';

test.beforeEach(({ page }) => resetWorkspace(page));

const tiles = (page: Page) => page.locator('.metrics section strong.money');

// One line, no overflow, right-aligned and unbroken, whatever the text inside.
async function expectOneLineTile(page: Page, index: number) {
  const box = await tiles(page).nth(index).evaluate((el) => {
    const style = getComputedStyle(el);
    return {
      textAlign: style.textAlign,
      whiteSpace: style.whiteSpace,
      scrollWidth: el.scrollWidth,
      clientWidth: el.clientWidth,
      height: el.getBoundingClientRect().height,
      lineHeight: parseFloat(style.lineHeight) || parseFloat(style.fontSize) * 1.2,
    };
  });
  expect(box.textAlign).toBe('right');
  expect(box.whiteSpace).toBe('nowrap');
  expect(box.scrollWidth).toBeLessThanOrEqual(box.clientWidth);
  expect(box.height).toBeLessThan(1.6 * box.lineHeight);
}

test('credit-card overview tiles show ISO-code amounts on one right-aligned line', async ({ page }) => {
  await page.goto('#/accounts/detail/credit-card');
  await expect(page.getByRole('heading', { name: 'Revolving card', level: 1, exact: true })).toBeVisible();
  const count = await tiles(page).count();
  expect(count).toBeGreaterThan(0);
  for (let i = 0; i < count; i += 1) {
    const text = ((await tiles(page).nth(i).textContent()) ?? '').replace(/ /g, ' ');
    expect(text).toMatch(/^USD -?[\d,]+\.\d{2,6}$/);
    await expectOneLineTile(page, i);
  }
  await expect(page.locator('.metrics section').filter({ hasText: 'Purchases' }).locator('strong')).toHaveText('USD 1,000.00');
});

test('a 15-digit negative amount stays on one line, also on a phone', async ({ page }) => {
  await page.goto('#/accounts/detail/credit-card');
  await expect(tiles(page).first()).toBeVisible();
  await tiles(page).first().evaluate((el) => { el.textContent = 'USD -999,999,999,999,999.00'; });
  await expectOneLineTile(page, 0);
  await page.setViewportSize({ width: 375, height: 812 });
  await expectOneLineTile(page, 0);
});

test('the accounts list right-aligns its amounts as tabular figures', async ({ page }) => {
  await page.goto('#/accounts');
  const cell = page.locator('tr').filter({ hasText: 'Revolving card' }).first().locator('td.numeric').first();
  await expect(cell).toBeVisible();
  expect(((await cell.textContent()) ?? '')).toMatch(/^USD\s/);
  const style = await cell.evaluate((el) => ({ align: getComputedStyle(el).textAlign, variant: getComputedStyle(el).fontVariantNumeric }));
  expect(style.align).toBe('right');
  expect(style.variant).toContain('tabular-nums');
});

test('the credit-card history right-aligns amounts and shows no dollar sign', async ({ page }) => {
  await page.goto('#/accounts/detail/credit-card');
  const history = panel(page, 'Posting history');
  await expect(history).toBeVisible();
  const header = history.locator('th.numeric').first();
  await expect(header).toBeVisible();
  expect(await header.evaluate((el) => getComputedStyle(el).textAlign)).toBe('right');
  const cells = history.locator('td.numeric');
  expect(await cells.count()).toBeGreaterThan(0);
  expect(await cells.first().evaluate((el) => getComputedStyle(el).textAlign)).toBe('right');
  await expect(page.locator('body')).not.toContainText(/\$\d/);
});

test('a 15-digit amount in the opening preview facts reflows instead of overflowing, also on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto('#/accounts/new/fixed-mortgage-v1');
  await page.getByLabel('Account name').fill('Wide amounts');
  await page.getByLabel('Opening date').fill('2027-03-15');
  await page.getByLabel('Loan amount').fill('300000');
  await page.getByLabel('Term').fill('25');
  await page.getByRole('button', { name: 'Review opening' }).click();
  const facts = page.locator('.posting-facts');
  await expect(facts.first()).toBeVisible();
  const amounts = page.locator('.posting-facts dd .money');
  const count = await amounts.count();
  expect(count).toBeGreaterThan(0);
  for (let i = 0; i < count; i += 1) {
    await amounts.nth(i).evaluate((el) => { el.textContent = 'USD -999,999,999,999,999.00'; });
    const box = await amounts.nth(i).evaluate((el) => {
      const dd = el.closest('dd')!;
      const cell = dd.getBoundingClientRect();
      const grid = dd.closest('.posting-facts')!.getBoundingClientRect();
      return { scroll: dd.scrollWidth, client: dd.clientWidth, right: cell.right, gridRight: grid.right, moneyRight: el.getBoundingClientRect().right };
    });
    expect(box.scroll).toBeLessThanOrEqual(box.client);
    expect(box.right).toBeLessThanOrEqual(box.gridRight + 0.5);
    expect(box.moneyRight).toBeLessThanOrEqual(box.right + 0.5);
  }
});
