import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { confirmOpening, expect, publishDraft, resetWorkspace, test } from './fixtures';

// Every bundled Account Type is created again through Product Studio, as a new lineage, and an
// account of it is opened through its opening form with the seeded demo account's inputs.
// The configuration is pasted through Edit JSON (advanced); its calendars are bound in Schedules, where Studio chooses them.
// The bundles are read from engine/src/seed.rs so a product added there is covered here too.

type Field = { id: string; label: string };
type Presentation = { account_type: { label: string }; opening?: { fields?: Field[] } };
type Seed = { form: { opened_on: string; mode?: string; values: Record<string, string> } };

// Paths are relative to the repository root, where Playwright runs.
const read = <T,>(file: string): T => JSON.parse(readFileSync('engine/fixtures/' + file, 'utf8')) as T;

const bundles = [...readFileSync('engine/src/seed.rs', 'utf8')
  .matchAll(/bundle!\("([^"]+)", \["([^"]+)"[^\]]*\], "([^"]+)"\)/g)]
  .map(([, configuration, seed, presentation]) => ({ configuration, seed, presentation }));

test('every bundled Account Type is covered', () => {
  expect(bundles.length).toBeGreaterThanOrEqual(21);
});

// One workspace for all of them: each type is a new lineage with its own label and account name,
// so they do not collide, and seeding the workspace once per type would dominate the run time.
test('every bundled Account Type is created in Product Studio and opens an account', async ({ page }) => {
  test.setTimeout(bundles.length * 45_000);
  await resetWorkspace(page);
  for (const bundle of bundles) await test.step(bundle.configuration, () => createAndOpen(page, bundle));
});

async function createAndOpen(page: Page, bundle: (typeof bundles)[number]) {
  const configuration = read<Record<string, unknown> & { name: string; calendars?: { name: string; is_default?: boolean }[] }>(bundle.configuration);
  const presentation = read<Presentation>(bundle.presentation);
  const seed = read<Seed>(bundle.seed);
  const label = presentation.account_type.label + ' (UI)';
  const { calendars = [], ...withoutCalendars } = configuration;
  const sections = page.getByRole('navigation', { name: 'Draft sections' });

  await page.goto('#/studio/account-types');
  await page.getByRole('link', { name: 'New Account Type' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('New Account Type');

  // A new lineage: the engine name and the label differ from the bundled type.
  await sections.getByRole('link', { name: /^JSON/ }).click();
  const pane = (title: string) => page.getByRole('region', { name: title });
  const paste = async (title: string, text: string) => {
    await pane(title).getByRole('button', { name: 'Edit JSON (advanced)' }).click();
    await pane(title).getByRole('textbox', { name: title.replace('JSON', 'JSON text') }).fill(text);
    const apply = pane(title).getByRole('button', { name: 'Apply' });
    await expect(apply).toBeEnabled();
    await apply.click();
    await expect(pane(title).getByRole('textbox')).toHaveCount(0);
  };
  await paste('Configuration JSON', JSON.stringify({ ...withoutCalendars, name: 'ui_' + configuration.name }, null, 2));
  await paste('Presentation JSON', JSON.stringify({ ...presentation, account_type: { ...presentation.account_type, label } }, null, 2));

  // The calendars the type names: the published one of that name when there is one, otherwise a new one.
  if (calendars.length) {
    await sections.getByRole('link', { name: /Schedules/ }).click();
    for (const { name, is_default } of calendars) {
      const choice = page.getByLabel('Calendar to bind');
      // The published calendars are listed once they have loaded.
      await expect(choice).toBeVisible();
      await expect(choice.locator('option')).not.toHaveCount(1);
      if (await choice.locator('option', { hasText: new RegExp('^' + name + '$') }).count()) {
        await choice.selectOption(name);
        await page.getByRole('button', { name: 'Bind calendar' }).click();
      } else {
        await page.getByLabel('New calendar name').fill(name);
        await page.getByRole('button', { name: 'Create calendar' }).click();
      }
      await expect(page.locator(`[data-tour="calendar:${name}"]`)).toBeVisible();
      // The bundle's default calendars are defaults in Studio too, so a new account has them chosen.
      if (is_default) {
        await page.locator(`[data-tour="calendar:${name}:edit"]`).click();
        await page.getByLabel(`Default calendar ${name}`).check();
      }
    }
  }

  await page.getByRole('button', { name: 'Validate' }).click();
  await expect(page.locator('[data-tour="studio:draft-state"]')).toHaveText('Valid');
  await publishDraft(page, 'Created by the every-type test');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(label);
  await expect(page.getByText('Revision 1', { exact: true })).toBeVisible();

  await page.locator('[data-tour="studio:open-account"]').click();
  // The revision's own preview has the same labels until the opening page replaces it.
  await expect(page.getByRole('button', { name: 'Review opening' })).toBeVisible();
  // Not a prefix of a seeded account's name, so 'Open <seeded name>' links stay unambiguous.
  const name = 'Studio copy of ' + presentation.account_type.label;
  await page.getByLabel('Account name').fill(name);
  await page.getByLabel('Opening date').fill(seed.form.opened_on);
  if (seed.form.mode && await page.getByLabel('Account mode').count()) {
    await page.getByLabel('Account mode').selectOption(seed.form.mode);
  }
  for (const field of presentation.opening?.fields ?? []) {
    const value = seed.form.values[field.id];
    if (value !== undefined) await page.getByLabel(field.label, { exact: true }).fill(value);
  }
  await page.getByRole('button', { name: 'Review opening' }).click();
  await confirmOpening(page);
  await expect(page.getByRole('link', { name: label + ' · revision 1' })).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);

  await page.goto('#/accounts');
  await expect(page.getByRole('link', { name: 'Open ' + name })).toBeVisible();
}
