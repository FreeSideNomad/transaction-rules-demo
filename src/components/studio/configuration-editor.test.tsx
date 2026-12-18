import { expect, test } from 'bun:test';
import { readFileSync, readdirSync } from 'node:fs';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { fixture, pending, problem } from '../../test/fake-api';
import { fill } from '../../test/fill';
import { renderStudio } from '../../test/render';
import { revisions, studioApi, validatingEdit } from '../../test/studio-api';
import repeatedPosition from '../../test/fixtures/validation-repeated-position-refused.json';
import withBonus from '../../test/fixtures/describe-tiered-savings-v2-with-bonus.json';
import triggerCycle from '../../test/fixtures/validation-trigger-cycle-refused.json';

type Config = Record<string, any>;
const user = () => userEvent.setup({ delay: null });
const sections = () => screen.getByRole('navigation', { name: 'Draft sections' });
const goTo = (u: ReturnType<typeof user>, name: RegExp) => u.click(within(sections()).getByRole('link', { name }));
const jsonOf = async () => (await screen.findByRole('region', { name: 'Configuration JSON' })).querySelector('pre')!;
const draftOf = async (revision: keyof typeof revisions, section?: RegExp, routes: Parameters<typeof studioApi>[0] = {}, u = user()) => {
  renderStudio(`#/studio/account-types/${revision}/edit`, studioApi(routes));
  await screen.findByTestId('studio:draft-state');
  if (section) await goTo(u, section);
  return u;
};

/** Replaces the configuration through Edit JSON (advanced), the way a person would paste one. */
async function applyConfiguration(u: ReturnType<typeof user>, change: (configuration: Config) => void) {
  await goTo(u, /^JSON/);
  const config = within(await screen.findByRole('region', { name: 'Configuration JSON' }));
  await u.click(config.getByRole('button', { name: 'Edit JSON (advanced)' }));
  const text = config.getByRole('textbox', { name: 'Configuration JSON text' }) as HTMLTextAreaElement;
  const configuration = JSON.parse(text.value);
  change(configuration);
  fill(text, JSON.stringify(configuration, null, 2));
  await u.click(config.getByRole('button', { name: 'Apply' }));
  expect(config.queryByRole('textbox')).not.toBeInTheDocument();
  return configuration;
}

test('a transaction type is added with a rule and appears in the JSON and the suggested note', async () => {
  const savings = revisions['tiered-savings-v2'];
  const edited = structuredClone(savings.configuration) as Config;
  edited.transaction_types.push({ name: 'bonus', rules: [['Credit', 'balance']], maximum_precision: false });
  const u = await draftOf('tiered-savings-v2', /Transactions & rules/, validatingEdit(edited, () => fixture(withBonus)));
  await u.click(await screen.findByRole('button', { name: 'Add transaction type' }));
  await u.click(await screen.findByRole('button', { name: 'Rename transaction1' }));
  const name = screen.getByLabelText('New name for transaction1');
  fill(name, 'bonus');
  await u.type(name, '{Enter}');
  await u.click(await screen.findByRole('button', { name: 'Details of bonus' }));
  const panel = within(await screen.findByRole('dialog', { name: 'Transaction type bonus' }));
  await u.click(panel.getByRole('button', { name: 'Add position rule' }));
  await u.selectOptions(panel.getByLabelText('Position of rule 1'), 'balance');
  await u.click(panel.getByRole('button', { name: /^Close/ }));
  await goTo(u, /^JSON/);
  expect(await jsonOf()).toHaveTextContent('"bonus"');
  await u.click(screen.getByRole('button', { name: 'Validate' }));
  await screen.findByText('Valid');
  await u.click(screen.getByTestId('studio:publish'));
  expect((within(await screen.findByRole('dialog')).getByLabelText('Note') as HTMLTextAreaElement).value).toMatch(/Transactions: added bonus/);
});

test('valid JSON with the wrong shape is refused with a problem and the sections still show the draft', async () => {
  const u = await draftOf('tiered-savings-v2', /^JSON/);
  const config = within(await screen.findByRole('region', { name: 'Configuration JSON' }));
  await u.click(config.getByRole('button', { name: 'Edit JSON (advanced)' }));
  const text = config.getByRole('textbox', { name: 'Configuration JSON text' }) as HTMLTextAreaElement;
  const configuration = JSON.parse(text.value);
  configuration.transaction_types = [{ name: 'a' }];
  fill(text, JSON.stringify(configuration));
  expect(config.getByRole('alert')).toHaveTextContent('transaction_types[0] has no rules list.');
  expect(config.getByRole('button', { name: 'Apply' })).toBeDisabled();
  await goTo(u, /Transactions & rules/);
  expect(await screen.findByRole('table', { name: 'Transaction types' })).toHaveTextContent('deposit');
});

test('a refused rename names the problem and leaves the draft unchanged', async () => {
  const u = await draftOf('fixed-mortgage-v1', /^JSON/);
  const before = (await jsonOf()).textContent;
  await goTo(u, /Overview/);
  await u.click(within(await screen.findByRole('table', { name: 'Positions' })).getByRole('button', { name: 'Rename accrued' }));
  const name = screen.getByLabelText('New name for accrued');
  fill(name, 'principal');
  await u.type(name, '{Enter}');
  const alerts = screen.getAllByRole('alert').filter(alert => alert.textContent?.includes('Another position is named principal.'));
  expect(alerts.length).toBeGreaterThan(0);
  for (const alert of alerts) expect(alert).toBeVisible();
  await u.type(name, '{Escape}');
  await goTo(u, /^JSON/);
  expect((await jsonOf()).textContent).toBe(before);
});

test('names, replay minimums and settings are edited in Overview', async () => {
  const u = await draftOf('fixed-mortgage-v1');
  const positions = () => screen.getByRole('table', { name: 'Positions' });
  await u.click(screen.getByRole('button', { name: 'Add position' }));
  const minimum = await within(positions()).findByLabelText('Replay minimum of position1');
  fill(minimum, '0.01');
  await u.type(minimum, '{Enter}');
  const days = screen.getByLabelText('Max back-value days');
  await u.click(days);
  fill(days, '30');
  await u.tab();
  await goTo(u, /^JSON/);
  expect(await jsonOf()).toHaveTextContent('"position1": "0.01"');
  expect(await jsonOf()).toHaveTextContent('"max_back_value_days": 30');
  await goTo(u, /Overview/);
  // Only whole numbers are accepted: a minus sign is refused where it was typed and the setting stays.
  const again = await screen.findByLabelText('Max back-value days');
  await u.click(again);
  fill(again, '-5');
  await u.tab();
  expect(screen.getByText('Enter a whole number.')).toBeVisible();
  await goTo(u, /^JSON/);
  expect(await jsonOf()).toHaveTextContent('"max_back_value_days": 30');
  await goTo(u, /Overview/);
  const cleared = await screen.findByLabelText('Max back-value days');
  await u.click(cleared);
  fill(cleared, '');
  await u.tab();
  const version = screen.getByLabelText('Version', { exact: true });
  await u.click(version);
  fill(version, '2');
  await u.tab();
  await u.click(version);
  fill(version, '');
  await u.tab();
  const row = within(positions()).getAllByRole('row').find(r => within(r).queryByRole('button', { name: 'Rename position1' }))!;
  await u.click(within(row).getByRole('button', { name: /More for row/ }));
  await u.click(await screen.findByRole('menuitem', { name: /Delete/ }));
  expect(screen.queryByRole('button', { name: 'Rename position1' })).not.toBeInTheDocument();
  await goTo(u, /^JSON/);
  expect(await jsonOf()).not.toHaveTextContent('max_back_value_days');
  expect(await jsonOf()).not.toHaveTextContent('"version"');
  expect(await jsonOf()).not.toHaveTextContent('position1');
});

test('a name the engine refuses is counted on Overview and listed in the problems', async () => {
  const mortgage = revisions['fixed-mortgage-v1'];
  const expected = structuredClone(mortgage.configuration) as Config;
  expected.positions[1] = expected.positions[0];
  renderStudio('#/studio/account-types/fixed-mortgage-v1/edit', studioApi(
    validatingEdit(expected, () => problem(422, repeatedPosition as Parameters<typeof problem>[1]))));
  const u = user();
  await screen.findByTestId('studio:draft-state');
  const broken = await applyConfiguration(u, c => { c.positions[1] = c.positions[0]; });
  await u.click(screen.getByRole('button', { name: 'Validate' }));
  await waitFor(() => expect(screen.getByTestId('studio:nav:overview')).toHaveTextContent('problem'));
  const problems = await screen.findByLabelText('Problems');
  expect(problems).toHaveTextContent(`Another position is named ${broken.positions[0]}.`);
  // The message also stands beside the name, and stays there while the name is being renamed.
  await goTo(u, /Overview/);
  const row = within(await screen.findByRole('table', { name: 'Positions' })).getAllByRole('row')[2];
  const message = row.querySelector('.field-error')!;
  expect(message).toBeVisible();
  const text = message.textContent!;
  expect(text).toContain(`Another position is named ${broken.positions[0]}.`);
  await u.click(within(row).getByRole('button', { name: `Rename ${broken.positions[1]}` }));
  expect(within(await screen.findByRole('table', { name: 'Positions' })).getAllByRole('row')[2].querySelector('.field-error')!.textContent).toBe(text);
  expect(screen.getByTestId('studio:publish')).toBeDisabled();
});

test('a new Account Type is named in Overview and an existing one cannot be renamed', async () => {
  const u = user();
  // A new draft is not a seeded configuration: its validation (800 ms after the last change) never answers here.
  renderStudio('#/studio/account-types/new', studioApi({ 'POST /account-type-validations': () => pending() }));
  const name = await screen.findByLabelText('Name', { exact: true });
  expect(window.location.hash).toMatch(/^#\/studio\/drafts\/[0-9a-f]+$/);
  await u.click(name);
  fill(name, 'gold-saver');
  await u.tab();
  await goTo(u, /^JSON/);
  expect(await jsonOf()).toHaveTextContent('"name": "gold-saver"');
  act(() => { window.location.hash = '#/studio/account-types/tiered-savings-v2/edit'; });
  await waitFor(() => expect(window.location.hash).toMatch(/^#\/studio\/drafts\/[0-9a-f]+$/));
  await screen.findByRole('heading', { level: 1, name: 'Tiered savings' });
  await goTo(u, /Overview/);
  expect(screen.queryByLabelText('Name', { exact: true })).not.toBeInTheDocument();
  expect(screen.getByRole('region', { name: 'Identity' })).toHaveTextContent('tiered_savings');
});

test('a trigger cycle, and a type that is frozen and internal, are counted and marked where they are fixed', async () => {
  const savings = revisions['tiered-savings-v2'];
  const expected = structuredClone(savings.configuration) as Config;
  const [one, two] = expected.transaction_types.map((type: { name: string }) => type.name);
  Object.assign(expected.transaction_types[0], { frozen: true, internal: true });
  expected.triggered_transactions = [
    { name: 'loopA', trigger: one, generated: two, amount_expression: '1' },
    { name: 'loopB', trigger: two, generated: one, amount_expression: '1' },
  ];
  renderStudio('#/studio/account-types/tiered-savings-v2/edit', studioApi(
    validatingEdit(expected, () => problem(422, triggerCycle as Parameters<typeof problem>[1]))));
  const u = user();
  await screen.findByTestId('studio:draft-state');
  await applyConfiguration(u, c => {
    Object.assign(c.transaction_types[0], { frozen: true, internal: true });
    c.triggered_transactions = expected.triggered_transactions;
  });
  await u.click(screen.getByRole('button', { name: 'Validate' }));
  await waitFor(() => expect(screen.getByTestId('studio:nav:rules')).toHaveTextContent('problem'));
  await goTo(u, /Transactions & rules/);
  await u.click(await screen.findByRole('button', { name: `Details of ${one}` }));
  const panel = within(await screen.findByRole('dialog', { name: `Transaction type ${one}` }));
  expect(panel.getByLabelText('Internal').getAttribute('aria-invalid')).toBe('true');
  expect(panel.getByText('cannot be both frozen and internal', { exact: false })).toBeVisible();
  await u.click(panel.getByRole('button', { name: /Close/ }));
  await u.click(await screen.findByTestId('rule:loopA'));
  const aside = await screen.findByRole('dialog', { name: 'Rule loopA' });
  const rule = within(aside);
  expect(rule.getAllByText(/form a cycle/)[0]).toBeVisible();
  // The cycle is a problem of the rule itself, so it stands in the field of the trigger that starts it.
  const field = Array.from(aside.querySelectorAll('.studio-field')).find(f => f.textContent?.includes('Trigger'))!;
  expect(field.querySelector('.field-error')).toHaveTextContent('form a cycle');
});

// The test DOM applies no stylesheet, so the computed style the e2e test read is checked in the CSS itself: the
// header badge is a plain `.badge` (no Terms badge class), and the one `.badge` rule gives the page-chrome style.
test('the header badge keeps the page-chrome style, not the Terms badge style', async () => {
  await draftOf('tiered-savings-v2');
  const badge = document.querySelector('.studio-title .badge') as HTMLElement;
  expect(badge).toBeVisible();
  expect(badge.className).toBe('badge');
  const rule = (css: string, selector: string) => new RegExp('(?:^|\\})\\s*' + selector.replace(/[.[\]"=]/g, '\\$&') + '\\s*\\{([^}]*)\\}').exec(css)?.[1] ?? '';
  const sheets = ['../../styles.css', ...readdirSync(new URL('.', import.meta.url)).filter(file => file.endsWith('.css'))]
    .map(file => readFileSync(new URL(file, import.meta.url), 'utf8'));
  const [chrome] = sheets;
  expect(rule(chrome, '.badge')).toMatch(/border-radius:\s*5px/);
  expect(rule(chrome, '.badge')).toMatch(/font-weight:\s*740/);
  // Nothing else restyles a bare .badge: the Terms badges are .term-badge*, which the header badge does not carry.
  expect(sheets.filter(css => rule(css, '.badge') !== '')).toHaveLength(1);
  expect(chrome).not.toMatch(/(^|[\s,}])\.term-badge[^{]*\.badge|\.badge\s*,\s*\.term-badge/);
});
