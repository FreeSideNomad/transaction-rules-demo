import { expect, resetWorkspace, test } from './fixtures';

test.beforeEach(async ({ page }) => {
  await resetWorkspace(page);
});

test('JSON is read-only until advanced editing is switched on, and bad text cannot be applied', async ({ page }) => {
  await page.goto('#/studio/account-types/tiered-savings-v2/edit');
  await page.getByRole('link', { name: /^JSON/ }).click();
  const config = page.getByRole('region', { name: 'Configuration JSON' });
  const publish = page.getByRole('button', { name: 'Publish…' });
  await expect(config.getByRole('textbox')).toHaveCount(0);
  await expect(config).toContainText('"tiered_savings"');
  // The baseline: the draft is valid and Publish is ready before any JSON is typed.
  await expect(publish).toBeEnabled();
  await config.getByRole('button', { name: 'Edit JSON (advanced)' }).click();
  const text = config.getByRole('textbox', { name: 'Configuration JSON text' });
  await text.fill('{ not json');
  await expect(config.getByRole('button', { name: 'Apply' })).toBeDisabled();
  await expect(config.getByRole('alert')).toBeVisible();
  // Unapplied text holds Publish back.
  await expect(publish).toBeDisabled();
  await expect(publish).toHaveAttribute('title', /Finish the entries marked as problems/);
  await config.getByRole('button', { name: 'Revert' }).click();
  await expect(config.getByRole('textbox')).toHaveCount(0);
  await expect(publish).toBeEnabled();
});

test('text typed just before a reload is still there afterwards', async ({ page }) => {
  const { config, text } = await openJson(page);
  await text.fill('{ typed just before the reload');
  await page.reload();
  await page.getByRole('link', { name: /^JSON/ }).click();
  await expect(config.getByRole('textbox', { name: 'Configuration JSON text' })).toHaveValue('{ typed just before the reload');
});

test('a presentation the sections could not show is refused', async ({ page }) => {
  await page.goto('#/studio/account-types/tiered-savings-v2/edit');
  await page.getByRole('link', { name: /^JSON/ }).click();
  const presentation = page.getByRole('region', { name: 'Presentation JSON' });
  await presentation.getByRole('button', { name: 'Edit JSON (advanced)' }).click();
  await presentation.getByRole('textbox', { name: 'Presentation JSON text' }).fill('{"presentation_version":1,"opening":{"fields":[null]}}');
  await expect(presentation.getByRole('alert')).toContainText('opening.fields: entry 1 must be an object');
  await expect(presentation.getByRole('button', { name: 'Apply' })).toBeDisabled();
  // Text the heading would render is checked too, so the editor stays usable.
  await presentation.getByRole('textbox', { name: 'Presentation JSON text' }).fill('{"presentation_version":1,"account_type":{"label":{}}}');
  await expect(presentation.getByRole('alert')).toContainText('account_type.label must be text');
  await expect(presentation.getByRole('button', { name: 'Apply' })).toBeDisabled();
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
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

async function openJson(page: import('@playwright/test').Page) {
  await page.goto('#/studio/account-types/tiered-savings-v2/edit');
  await page.getByRole('link', { name: /^JSON/ }).click();
  const config = page.getByRole('region', { name: 'Configuration JSON' });
  await config.getByRole('button', { name: 'Edit JSON (advanced)' }).click();
  return { config, text: config.getByRole('textbox', { name: 'Configuration JSON text' }) };
}
const edited = async (text: import('@playwright/test').Locator, change: (c: Record<string, unknown>) => void) => {
  const c = JSON.parse(await text.inputValue()) as Record<string, unknown>;
  change(c);
  await text.fill(JSON.stringify(c, null, 2));
};

test('a valid configuration applies and lands in the draft', async ({ page }) => {
  const { config, text } = await openJson(page);
  await edited(text, c => { c.max_back_value_days = 7; });
  await config.getByRole('button', { name: 'Apply' }).click();
  await expect(config.getByRole('textbox')).toHaveCount(0);
  await expect(config).toContainText('"max_back_value_days": 7');
  await expect.poll(() => page.evaluate(() => localStorage.getItem('studio.drafts.v1')?.includes('"max_back_value_days":7'))).toBe(true);
});

test('the name of an edit draft cannot be changed from the JSON', async ({ page }) => {
  const { config, text } = await openJson(page);
  await edited(text, c => { c.name = 'another_name'; });
  await expect(config.getByRole('alert')).toContainText('cannot change on an edit draft');
  await expect(config.getByRole('button', { name: 'Apply' })).toBeDisabled();
});

test('pasted calendars that differ from the chosen ones are refused', async ({ page }) => {
  const { config, text } = await openJson(page);
  await edited(text, c => { c.calendars = [{ name: 'made_up' }]; });
  await expect(config.getByRole('alert')).toContainText('Schedules');
  await expect(config.getByRole('button', { name: 'Apply' })).toBeDisabled();
});

test('unapplied text survives a change of section and still holds Publish back', async ({ page }) => {
  const { config, text } = await openJson(page);
  await text.fill('{ not json');
  await page.getByRole('link', { name: /Overview/ }).click();
  await expect(page.getByRole('button', { name: 'Publish…' })).toBeDisabled();
  await expect(page.locator('[data-tour="studio:nav:json"]')).toContainText('problem');
  await page.getByRole('link', { name: /^JSON/ }).click();
  await expect(config.getByRole('textbox', { name: 'Configuration JSON text' })).toHaveValue('{ not json');
  await config.getByRole('button', { name: 'Revert' }).click();
  await expect(page.locator('[data-tour="studio:nav:json"]')).not.toContainText('problem');
});

test('a revision shows its calendars in the configuration JSON', async ({ page }) => {
  await page.goto('#/studio/account-types/calendar-mortgage-v1?section=json');
  await expect(page.getByRole('region', { name: 'Configuration JSON' })).toContainText('"calendars"');
});

test('a configuration without its name is refused', async ({ page }) => {
  const { config, text } = await openJson(page);
  await edited(text, c => { delete c.name; });
  await expect(config.getByRole('alert')).toContainText('needs its name');
  await expect(config.getByRole('button', { name: 'Apply' })).toBeDisabled();
});

test('text started before the draft changed cannot be applied over the change', async ({ page }) => {
  const { config } = await openJson(page);
  await page.getByRole('link', { name: /Overview/ }).click();
  const days = page.getByLabel('Max back-value days');
  await days.fill('9');
  await days.press('Enter');
  await page.getByRole('link', { name: /^JSON/ }).click();
  await expect(config.getByRole('alert')).toContainText('The draft changed since you started editing');
  await expect(config.getByRole('button', { name: 'Apply' })).toBeDisabled();
  await config.getByRole('button', { name: 'Revert' }).click();
  await config.getByRole('button', { name: 'Edit JSON (advanced)' }).click();
  await expect(config.getByRole('button', { name: 'Apply' })).toBeEnabled();
});

test('the read-only JSON is named for a screen reader by its pane', async ({ page }) => {
  await page.goto('#/studio/account-types/tiered-savings-v2/edit');
  await page.getByRole('link', { name: /^JSON/ }).click();
  const config = page.getByRole('region', { name: 'Configuration JSON' });
  await expect(config).toContainText('"tiered_savings"');
  await expect(config.locator('pre')).toHaveAccessibleName('Configuration JSON');
});
