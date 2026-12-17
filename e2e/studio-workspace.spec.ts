import { expect, resetWorkspace, test } from './fixtures';

test.beforeEach(async ({ page }) => {
  await resetWorkspace(page);
});

test('the legacy edit route opens a draft that survives reload', async ({ page }) => {
  await page.goto('#/studio/account-types/tiered-savings-v2/edit');
  await expect(page).toHaveURL(/#\/studio\/drafts\/[0-9a-f]+$/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Tiered savings');
  await expect(page.getByText('Draft of revision 1')).toBeVisible();
  const positions = page.getByRole('table', { name: 'Positions' });
  await positions.getByLabel('Label of balance').fill('Main balance');
  await positions.getByLabel('Label of balance').press('Enter');
  const bar = page.getByRole('region', { name: 'Draft actions' });
  // The autosave is debounced, so wait until the browser really holds the edit before reloading.
  await expect.poll(() => page.evaluate(() => localStorage.getItem('studio.drafts.v1')?.includes('Main balance'))).toBe(true);
  await expect(bar).toContainText('Saved');
  await page.reload();
  await expect(positions.getByLabel('Label of balance')).toHaveValue('Main balance');
  await page.goto('#/studio/account-types/tiered-savings-v2/edit');
  await expect(positions.getByLabel('Label of balance')).toHaveValue('Main balance'); // same edit draft reopened
});

test('a position that rules use cannot be deleted, and the menu says why', async ({ page }) => {
  await page.goto('#/studio/account-types/tiered-savings-v2/edit');
  // The Properties table also has a row 1, so the menu is looked up inside Positions.
  await page.getByRole('table', { name: 'Positions' }).getByRole('button', { name: 'More for row 1' }).click();
  await expect(page.getByRole('menuitem', { name: /Delete/ })).toBeDisabled();
  await expect(page.getByRole('menuitem', { name: /Delete/ })).toContainText('Used by');
});

test('validation counts problems per section, shows them at their field, and holds Publish back', async ({ page }) => {
  await page.goto('#/studio/account-types/tiered-savings-v2/edit');
  const publish = page.locator('[data-tour="studio:publish"]');
  await expect(publish).toBeEnabled();
  await page.getByRole('button', { name: 'Rename balance' }).click();
  await page.getByLabel('New name for balance').fill('balance2');
  await page.getByLabel('New name for balance').press('Enter');
  const state = page.locator('[data-tour="studio:draft-state"]');
  const bar = page.getByRole('region', { name: 'Draft actions' });
  await bar.getByRole('button', { name: 'Validate' }).click();
  await expect(state).toHaveText('Valid');
  await expect(page.locator('[data-tour="studio:nav:rules"]')).not.toContainText('problem');
  await expect(bar.getByRole('button', { name: /problem/ })).toHaveCount(0);
  // A problem in Overview is counted on its section and shown at its field, while the draft is otherwise valid.
  const overview = page.locator('[data-tour="studio:nav:overview"]');
  const positions = page.getByRole('table', { name: 'Positions' });
  const minimum = positions.getByLabel('Replay minimum of balance2');
  await minimum.fill('not a number');
  await minimum.press('Enter');
  await expect(bar.getByRole('button', { name: /problem/ })).toBeVisible();
  await expect(overview).toContainText('1 problem');
  await expect(positions.locator('.field-error')).toBeVisible();
  await bar.getByRole('button', { name: 'Validate' }).click();
  await expect(page.getByRole('region', { name: 'Problems' }).or(page.getByLabel('Problems'))).toBeVisible();
  await page.keyboard.press('Escape');
  await minimum.fill('');
  await minimum.press('Enter');
  await expect(overview).not.toContainText('problem');
  await bar.getByRole('button', { name: 'Validate' }).click();
  await expect(state).toHaveText('Valid');
  // A wrong amount in a rule is a problem the engine reports, counted on that section.
  await page.getByRole('link', { name: /Transactions & rules/ }).click();
  await page.locator('[data-tour="rule:interest"]').click();
  const amount = page.locator('[data-tour="rule:interest:amount"]');
  await amount.getByRole('button', { name: 'Show as text' }).click();
  await amount.getByRole('textbox').fill('account.nothing * 2');
  await amount.getByRole('textbox').press('Enter');
  await bar.getByRole('button', { name: 'Validate' }).click();
  await expect(page.locator('[data-tour="studio:nav:rules"]')).toContainText('problem');
  await expect(state).not.toHaveText('Valid');
  // Publish waits while the draft has problems, and says why.
  await expect(publish).toBeDisabled();
  await expect(publish).toHaveAttribute('title', /Fix the problems/);
  // A disabled button takes no focus: the reason is in the page too, and names the button (added on main).
  await expect(page.locator('.studio-publish-reason')).toHaveText(/Fix the problems/);
  await expect(publish).toHaveAccessibleDescription(/Fix the problems/);
});
