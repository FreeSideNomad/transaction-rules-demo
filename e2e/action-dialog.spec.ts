import { actionDialog, expect, panel, resetWorkspace, test } from './fixtures';

test.beforeEach(({ page }) => resetWorkspace(page));

test('the summary reads the prefilled inputs before anything is typed', async ({ page }) => {
  await page.goto('#/accounts/credit-card');
  await page.getByRole('button', { name: 'Payment', exact: true }).click();
  await expect(actionDialog(page, 'Payment')).toContainText('Posts Payment on 2026-12-31.');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Run day ends', exact: true }).click();
  // The target has no default, so the empty input asks for one.
  const run = actionDialog(page, 'Run day ends');
  await expect(run).toContainText('Choose a target date.');
  await run.getByLabel('Run through').fill('2026-12-31');
  await expect(run).toContainText('The business date is already 2026-12-31.');
});

/** Every action button on every account opens a dialog; none acts inline. */
test('every account action opens a dialog', async ({ page }) => {
  test.setTimeout(240_000);
  await page.goto('#/accounts');
  const links = await page.locator('a.account-link').evaluateAll(nodes =>
    [...new Set(nodes.map(node => (node as HTMLAnchorElement).hash))]);
  expect(links.length).toBeGreaterThan(2);
  for (const link of links) {
    for (const tab of ['', '/terms']) {
      await page.goto(link + tab);
      await expect(page.locator('header.page-title h1')).toBeVisible();
      if (tab) await expect(panel(page, 'Account terms').getByRole('heading', { name: 'Account properties' })).toBeVisible();
      // The header actions, and on the Terms tab the ones in the Account terms panel head (not the ledger's trace menu).
      const names = [
        ...await page.locator('header.page-title .actions button').allTextContents(),
        ...(tab ? await panel(page, 'Account terms').locator('.panel-head > button').allTextContents() : []),
      ];
      // A forecast account is a projection: its overview has no actions, and its Terms tab still has the override.
      if (tab || !link.endsWith('-forecast')) expect(names.length, `${link}${tab}`).toBeGreaterThan(0);
      for (const name of names) {
        const button = page.getByRole('button', { name, exact: true }).first();
        await button.click();
        await expect(page.getByRole('dialog'), `${link}${tab} ${name}`).toBeVisible();
        await page.keyboard.press('Escape');
        await expect(page.getByRole('dialog')).toHaveCount(0);
        await expect(button).toBeFocused();
      }
    }
  }
});
