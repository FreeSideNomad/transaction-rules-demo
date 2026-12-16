import { confirmOpening, expect, openDraft, resetWorkspace, test } from './fixtures';

const at = (page: import('@playwright/test').Page, key: string) => page.locator(`[data-tour="${key}"]`);

test('a blank draft carries the anchors the tours build with', async ({ page }) => {
  await resetWorkspace(page);
  await page.goto('#/studio/account-types');
  await at(page, 'studio:new').click();
  await expect(page).toHaveURL(/#\/studio\/drafts\//);
  await expect(at(page, 'studio:identity:description')).toBeEditable();
  await at(page, 'studio:positions:add').click();
  await expect(at(page, 'position:position1')).toBeVisible();
  await at(page, 'position:position1:name').getByRole('button', { name: 'Rename position1' }).click();
  await at(page, 'position:position1:name').getByRole('textbox').fill('balance');
  await at(page, 'position:position1:name').getByRole('textbox').press('Enter');
  for (const key of ['position:balance:label', 'position:balance:unit', 'position:balance:replay-minimum']) await expect(at(page, key)).toBeVisible();
  const expectAnchors = async (section: string, keys: string[]) => {
    await at(page, `studio:nav:${section}`).click();
    for (const key of keys) await expect(at(page, key), key).toBeVisible();
  };
  await expectAnchors('rates', ['studio:rates:add']);
  await expectAnchors('schedules', ['schedules:add', 'studio:add-calendar:choice', 'studio:add-calendar:bind']);
  await at(page, 'schedules:add').click();
  for (const key of ['frequency', 'interval', 'start', 'adjustment', 'details']) await expect(at(page, `schedule:schedule1:${key}`), key).toBeVisible();
  // The end controls live in the schedule's side panel.
  await at(page, 'schedule:schedule1:details').click();
  await expect(at(page, 'schedule:schedule1:end-type')).toBeVisible();
  await at(page, 'studio:panel:close').click();
  await expectAnchors('rules', ['transaction-types:add', 'studio:add-rule']);
  await at(page, 'transaction-types:add').click();
  await at(page, 'transaction-type:transaction1:details').click();
  await expect(at(page, 'transaction-type:transaction1:add-rule')).toBeVisible();
  await expect(at(page, 'transaction-type:transaction1:maximum-precision')).toBeVisible();
  await at(page, 'studio:panel:close').click();
  await expectAnchors('instalment', ['studio:instalment:enabled', 'constraints:add']);
  await expectAnchors('opening', ['opening-fields:add', 'studio:opening-transaction', 'studio:opening-steps:add']);
  await expectAnchors('screen', ['studio:overview:summary-position']);
});

test('the open account page and the action dialog carry their anchors', async ({ page }) => {
  await resetWorkspace(page);
  await page.goto('#/accounts/new/tiered-savings-v2');
  await expect(page.locator('select[name="mode"]')).toBeVisible();
  await page.getByLabel('Account name').fill('Anchors');
  await page.getByLabel('Opening date').fill('2026-12-01');
  await page.getByLabel(/deposit/i).first().fill('100');
  await at(page, 'opening:review').click();
  await expect(at(page, 'opening:confirm')).toBeVisible();
  await confirmOpening(page);
  await at(page, 'action:withdraw').click();
  const dialog = at(page, 'dialog');
  await dialog.getByLabel(/amount/i).first().fill('99999999');
  await at(page, 'dialog:preview').click();
  await expect(at(page, 'dialog:error')).toBeVisible();
});

test('an edit draft of a seeded type carries the row, panel and menu anchors', async ({ page }) => {
  await resetWorkspace(page);
  await openDraft(page, 'tiered-savings-v2');
  await at(page, 'studio:nav:rules').click();
  await at(page, 'rule:interest').click();
  for (const key of ['schedule', 'timing', 'posts', 'name', 'amount']) await expect(at(page, `rule:interest:${key}`), key).toBeVisible();
  await at(page, 'studio:panel:close').click();
  await at(page, 'studio:add-rule').click();
  await expect(at(page, 'studio:add-rule:scheduled')).toBeVisible();
  await expect(at(page, 'studio:add-rule:triggered')).toBeVisible();
  await page.keyboard.press('Escape');
  await at(page, 'transaction-type:withdrawal:details').click();
  for (const key of ['transaction-type:withdrawal:rule:1:op', 'transaction-type:withdrawal:rule:1:position']) await expect(at(page, key), key).toBeVisible();
  await at(page, 'studio:panel:close').click();

  await at(page, 'studio:nav:opening').click();
  await expect(at(page, 'opening-field:initial_deposit:label')).toBeVisible();
  for (const key of ['type', 'unit', 'required', 'min', 'default']) await expect(at(page, `opening-field:initial_deposit:${key}`), key).toBeVisible();
  await at(page, 'opening-field:initial_deposit:menu').click();
  await at(page, 'opening-field:initial_deposit:details').click();
  await expect(at(page, 'opening-field:initial_deposit:name')).toBeVisible();
  await at(page, 'studio:panel:close').click();
  await expect(at(page, 'source:property:margin')).toBeVisible();
  await expect(at(page, 'source:property:margin:comes-from')).toBeVisible();
  await at(page, 'studio:opening-steps:add').click();
  for (const kind of ['solve', 'advance', 'override']) await expect(at(page, `studio:opening-steps:add:${kind}`), kind).toBeVisible();
  await page.keyboard.press('Escape');

  await at(page, 'studio:nav:screen').click();
  await expect(at(page, 'studio:overview:featured:add')).toBeVisible();
  await expect(at(page, 'screen-actions:add')).toBeVisible();
  for (const key of ['label', 'kind', 'transaction-type', 'remove']) await expect(at(page, `screen-action:withdraw:${key}`), key).toBeVisible();
  await expect(at(page, 'screen-action:withdraw')).toBeVisible();
});
