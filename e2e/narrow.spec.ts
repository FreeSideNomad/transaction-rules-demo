import { actionDialog, expect, openDraft, panel, resetWorkspace, test } from './fixtures';

test.use({ viewport: { width: 375, height: 812 } });

const pages = [
  { path: '#/accounts', ready: 'Accounts' },
  { path: '#/accounts/tiered-savings', ready: 'Tiered Savings' },
  { path: '#/accounts/fixed-mortgage', ready: 'Fixed Mortgage' },
  { path: '#/accounts/credit-card/terms', ready: 'Revolving card' },
  { path: '#/accounts/new/tiered-savings-v2', ready: 'Open account' },
  { path: '#/studio/account-types', ready: 'Account types' },
  { path: '#/studio/calendars', ready: 'Calendars' },
  { path: '#/studio/account-types/tiered-savings-v2', ready: 'Tiered savings' },
  { path: '#/studio/account-types/fixed-mortgage-v1?section=schedules', ready: 'Fixed-rate mortgage' },
  { path: '#/workspace', ready: 'Workspace' },
];

// One sweep at 375 px, in Firefox and WebKit too: each step loads the app afresh, sharing one setup.
test('at 375 px every page fits and its controls stay in reach', { tag: '@cross' }, async ({ page }) => {
  await resetWorkspace(page);
  await test.step('pages fit a 375 px screen', async () => {
    for (const { path, ready } of pages) {
      await page.goto(path);
      await expect(page.getByRole('heading', { name: ready, level: 1 })).toBeVisible();
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflow, path).toBeLessThanOrEqual(0);
    }
  });
  await test.step('account actions stay reachable on a narrow screen', async () => {
    await page.goto('about:blank'); // a new document, so nothing open in the last step carries over
    await page.goto('#/accounts/tiered-savings');
    const deposit = page.getByRole('button', { name: 'Deposit', exact: true });
    await deposit.scrollIntoViewIfNeeded();
    await expect(deposit).toBeInViewport();
  });
  await test.step('an action dialog fits a narrow screen with its buttons in reach', async () => {
    await page.goto('about:blank'); // a new document, so nothing open in the last step carries over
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
  await test.step('an override period leaves its name readable on the Terms tab', async () => {
    await page.goto('about:blank'); // a new document, so nothing open in the last step carries over
    await page.goto('#/accounts/credit-card/terms');
    await page.getByRole('button', { name: 'Account override', exact: true }).click();
    const dialog = actionDialog(page, 'Account override');
    await dialog.getByLabel('Override type').selectOption({ label: 'Change posting rule' });
    await dialog.locator('select').filter({ has: page.getByRole('option', { name: 'late_fee · Scheduled posting' }) }).selectOption({ label: 'late_fee · Scheduled posting' });
    await dialog.getByLabel('Rule change').selectOption({ label: 'Suppress rule' });
    await dialog.getByLabel('Effective from').fill('2027-02-10');
    await dialog.getByLabel('Ends before (optional)').fill('2027-03-01');
    await expect(dialog).toContainText('From 2027-02-10 to 2027-03-01 (exclusive).');
    await dialog.getByRole('button', { name: 'Preview', exact: true }).click();
    await expect(dialog.getByRole('heading', { name: 'Preview' })).toBeVisible();
    await dialog.getByRole('button', { name: 'Apply', exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await expect(panel(page, 'Override applied')).toBeVisible();
    const overrides = panel(page, 'Account terms').locator('section.term-section').filter({ has: page.getByRole('heading', { name: /^Overrides/ }) });
    const name = overrides.locator('.term-row dt').first();
    await expect(name).toBeVisible();
    expect((await name.boundingBox())!.width).toBeGreaterThan(60);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  });
  await test.step('a draft fits a narrow screen: the sections are a select and the action bar stays in view', async () => {
    await page.goto('about:blank'); // a new document, so nothing open in the last step carries over
    await openDraft(page, 'tiered-savings-v2');
    await expect(page.getByRole('navigation', { name: 'Draft sections' })).toBeHidden();
    const select = page.getByLabel('Section', { exact: true });
    await expect(select).toBeVisible();
    await select.selectOption({ label: 'Rates' });
    await expect(page).toHaveURL(/drafts\/[0-9a-f]+\/rates$/);
    await expect(page.locator('[data-tour="rate:interest:preview"]')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    // The bar is sticky: it is in reach at the top of the page and at the bottom.
    const bar = page.getByRole('region', { name: 'Draft actions' });
    await expect(bar).toBeInViewport();
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await expect(bar).toBeInViewport();
    await expect(bar.locator('[data-tour="studio:publish"]')).toBeInViewport();
  });
});
