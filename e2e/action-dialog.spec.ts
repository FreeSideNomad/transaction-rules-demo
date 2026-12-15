import { actionDialog, expect, panel, resetWorkspace, test } from './fixtures';

test.beforeEach(({ page }) => resetWorkspace(page));

test('a payment posts through a dialog that traps focus and hands it back', async ({ page }) => {
  await page.goto('#/accounts/credit-card');
  const opener = page.getByRole('button', { name: 'Payment', exact: true });
  await opener.click();
  const dialog = actionDialog(page, 'Payment');
  await expect(dialog.getByLabel('Amount', { exact: true })).toBeFocused();
  for (let i = 0; i < 8; i++) {
    await page.keyboard.press('Tab');
    expect(await dialog.evaluate(node => node.contains(document.activeElement))).toBe(true);
  }
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(opener).toBeFocused();

  await opener.click();
  await dialog.getByLabel('Amount', { exact: true }).fill('100');
  await dialog.getByLabel('Value date').fill('2026-12-31');
  await expect(dialog).toContainText('Posts Payment of');
  await dialog.getByRole('button', { name: 'Post', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(opener).toBeFocused();
  // A year of history fills many pages, oldest first: the new payment is on the last one.
  const next = panel(page, 'Posting history').getByRole('button', { name: 'Next' });
  while (await next.isEnabled()) await next.click();
  await expect(panel(page, 'Posting history').locator('tbody tr').filter({ hasText: 'Triggered postings (5)' }).last()).toContainText('2026-12-31');
});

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

test('a rejected post shows its error inside the dialog', async ({ page }) => {
  await page.goto('#/accounts/credit-card');
  await page.getByRole('button', { name: 'Payment', exact: true }).click();
  const dialog = actionDialog(page, 'Payment');
  await dialog.getByLabel('Amount', { exact: true }).fill('100');
  await dialog.getByLabel('Value date').fill('2020-01-01'); // before the account opened: the server refuses it
  await dialog.getByRole('button', { name: 'Post', exact: true }).click();
  await expect(dialog.getByRole('alert')).toBeVisible();
  await expect(dialog).toBeVisible();
});

test('run day ends goes through a dialog that says what it will run', async ({ page }) => {
  await page.goto('#/accounts/credit-card');
  await page.getByRole('button', { name: 'Run day ends', exact: true }).click();
  const dialog = actionDialog(page, 'Run day ends');
  await dialog.getByLabel('Run through').fill('2027-01-02');
  await expect(dialog).toContainText(/Runs day ends from \d{4}-\d{2}-\d{2} to \d{4}-\d{2}-\d{2} \(2 days\)/);
  await dialog.getByRole('button', { name: 'Run', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByText(/Business date 2027-01-02/)).toBeVisible();
});

test('a deposit previews inside the dialog and an edit drops the preview', async ({ page }) => {
  await page.goto('#/accounts/tiered-savings');
  await page.getByRole('button', { name: 'Deposit', exact: true }).click();
  const dialog = actionDialog(page, 'Deposit');
  await dialog.getByLabel('Amount', { exact: true }).fill('250');
  await dialog.getByRole('button', { name: 'Preview', exact: true }).click();
  await expect(dialog.getByRole('cell', { name: 'Deposit', exact: true })).toBeVisible();
  await dialog.getByLabel('Amount', { exact: true }).fill('251');
  await expect(dialog.getByRole('table')).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Post', exact: true }).click();
  await expect(dialog).toHaveCount(0);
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
