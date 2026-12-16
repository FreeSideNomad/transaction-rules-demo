import { enableStudioNext, expect, resetWorkspace, test } from './fixtures';

test.beforeEach(async ({ page }) => {
  await enableStudioNext(page);
  await resetWorkspace(page);
});

test('JSON is read-only until advanced editing is switched on, and bad text cannot be applied', async ({ page }) => {
  await page.goto('#/studio/account-types/tiered-savings-v2/edit');
  await page.getByRole('link', { name: /^JSON/ }).click();
  const config = page.getByRole('region', { name: 'Configuration JSON' });
  await expect(config.getByRole('textbox')).toHaveCount(0);
  await expect(config).toContainText('"tiered_savings"');
  await config.getByRole('button', { name: 'Edit JSON (advanced)' }).click();
  const text = config.getByRole('textbox', { name: 'Configuration JSON text' });
  await text.fill('{ not json');
  await expect(config.getByRole('button', { name: 'Apply' })).toBeDisabled();
  await expect(config.getByRole('alert')).toBeVisible();
  // Unapplied text holds Publish back.
  await expect(page.getByRole('button', { name: 'Publish…' })).toBeDisabled();
  await config.getByRole('button', { name: 'Revert' }).click();
  await expect(config.getByRole('textbox')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Publish…' })).not.toHaveAttribute('title', /problems/);
});

test('applying valid JSON edits the draft', async ({ page }) => {
  await page.goto('#/studio/account-types/tiered-savings-v2/edit');
  await page.getByRole('link', { name: /^JSON/ }).click();
  const presentation = page.getByRole('region', { name: 'Presentation JSON' });
  await presentation.getByRole('button', { name: 'Edit JSON (advanced)' }).click();
  await presentation.getByRole('textbox', { name: 'Presentation JSON text' })
    .fill('{"presentation_version":1,"account_type":{"label":"Edited by JSON"}}');
  await presentation.getByRole('button', { name: 'Apply' }).click();
  await expect(presentation.getByRole('textbox')).toHaveCount(0);
  await expect(presentation).toContainText('Edited by JSON');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Edited by JSON');
});

test('the read-only revision view shows JSON without an Edit button', async ({ page }) => {
  await page.goto('#/studio/account-types/tiered-savings-v2?section=json');
  const config = page.getByRole('region', { name: 'Configuration JSON' });
  await expect(config).toContainText('"tiered_savings"');
  await expect(page.getByRole('region', { name: 'Presentation JSON' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Edit JSON (advanced)' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Edit', exact: true })).toHaveCount(0);
});
