import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { expect, resetWorkspace, test } from './fixtures';

// Every bundled Account Type is created again through Product Studio, as a new lineage, and an
// account of it is opened through its opening form with the seeded demo account's inputs.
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
  const configuration = read<Record<string, unknown> & { name: string }>(bundle.configuration);
  const presentation = read<Presentation>(bundle.presentation);
  const seed = read<Seed>(bundle.seed);
  const label = presentation.account_type.label + ' (UI)';

  await page.goto('#/studio/account-types');
  await page.getByRole('link', { name: 'New Account Type' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('New Account Type');

  // A new lineage: the engine name and the label differ from the bundled type.
  const config = page.getByRole('tablist', { name: 'Configuration sections' });
  await config.getByRole('tab', { name: 'Advanced (JSON)' }).click();
  await page.getByLabel('Account Type configuration JSON')
    .fill(JSON.stringify({ ...configuration, name: 'ui_' + configuration.name }, null, 2));

  await page.getByRole('button', { name: 'Add presentation document' }).click();
  await page.getByRole('tablist', { name: 'Presentation sections' }).getByRole('tab', { name: 'Advanced (JSON)' }).click();
  await page.getByLabel('Presentation document JSON').fill(JSON.stringify(
    { ...presentation, account_type: { ...presentation.account_type, label } }, null, 2));

  await page.getByRole('button', { name: 'Validate' }).click();
  await expect(page.getByText(/^Valid\. /)).toBeVisible();
  await page.getByLabel('Note').fill('Created by the every-type test');
  await page.getByRole('button', { name: 'Publish revision' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(label + ' · revision 1');

  await page.getByRole('link', { name: 'Open account' }).click();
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
  await page.getByRole('button', { name: 'Open account' }).click();
  await expect(page.getByRole('link', { name: label + ' · revision 1' })).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);

  await page.goto('#/accounts');
  await expect(page.getByRole('link', { name: 'Open ' + name })).toBeVisible();
}
