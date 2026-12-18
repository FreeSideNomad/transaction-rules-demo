import { expect, test } from 'bun:test';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { problem } from '../../test/fake-api';
import { fill } from '../../test/fill';
import { renderStudio } from '../../test/render';
import { seeded, studioWith } from '../../test/studio-more';
import overrideWithoutId from '../../test/fixtures/validation-balloon-mortgage-v1-override-without-id-refused.json';

type Json = Record<string, any>;
const user = () => userEvent.setup({ delay: null });
const sections = () => screen.getByRole('navigation', { name: 'Draft sections' });
const goTo = (u: ReturnType<typeof user>, name: RegExp) => u.click(within(sections()).getByRole('link', { name }));

/** Opens the edit draft of a revision and goes to a section through the nav. */
async function openDraft(u: ReturnType<typeof user>, revision: keyof typeof seeded, section?: RegExp, api = studioWith()) {
  renderStudio(`#/studio/account-types/${revision}/edit`, api);
  await screen.findByTestId('studio:draft-state');
  expect(window.location.hash).toMatch(/drafts\/[0-9a-f]+$/);
  if (section) await goTo(u, section);
}

test('the mortgage revision reads without JSON', async () => {
  const u = user();
  renderStudio('#/studio/account-types/fixed-mortgage-v1?section=opening', studioWith());
  expect(await screen.findByRole('heading', { level: 1 })).toHaveTextContent('Fixed-rate mortgage');
  expect(screen.getByText('Revision 1')).toBeVisible();
  const fields = within(await screen.findByRole('table', { name: 'Fields' }));
  expect(fields.getByRole('row', { name: /Loan amount/ })).toBeVisible();
  expect(fields.getByRole('row', { name: /Term/ })).toBeVisible();
  expect(screen.getByTestId('step:0')).toHaveTextContent('Solve instalments from');
  expect(within(screen.getByRole('table', { name: 'Where values come from' })).getByRole('row', { name: /end_date/ })).toBeVisible();
  await u.click(screen.getByTestId('studio:nav:screen'));
  expect(within(await screen.findByRole('table', { name: 'Actions' })).getByRole('row', { name: /Re-solve instalments/ })).toBeVisible();
  await u.click(screen.getByTestId('studio:nav:overview'));
  expect(within(await screen.findByRole('table', { name: 'Positions' })).getByRole('row', { name: /principal Outstanding principal/ })).toBeVisible();
  // The document itself is in the JSON section only.
  expect(screen.queryByText('"presentation_version"')).not.toBeInTheDocument();
  await u.click(screen.getByTestId('studio:nav:json'));
  expect(await screen.findByRole('region', { name: 'Presentation JSON' })).toHaveTextContent('"presentation_version": 1');
});

test('a field id must be unique and not empty', async () => {
  const u = user();
  await openDraft(u, 'fixed-mortgage-v1', /Opening form/);
  const row = await screen.findByTestId('opening-field:term_years');
  await u.click(within(row).getByRole('button', { name: /More for row/ }));
  await u.click(await screen.findByRole('menuitem', { name: 'Details' }));
  const panel = within(await screen.findByRole('dialog', { name: 'Field term_years' }));
  await u.click(panel.getByRole('button', { name: 'Rename field term_years' }));
  const id = panel.getByLabelText('New name for field term_years');
  fill(id, 'loan_amount');
  await u.type(id, '{Enter}');
  expect(panel.getByRole('alert')).toHaveTextContent('There is already a field loan_amount.');
  fill(id, '');
  await u.type(id, '{Enter}');
  expect(panel.getByRole('alert')).toHaveTextContent('A field needs an id.');
  await u.type(id, '{Escape}');
  expect(screen.getByLabelText('Label of term_years')).toHaveValue('Term');
});

test('the mortgage configuration reads without JSON', async () => {
  const u = user();
  renderStudio('#/studio/account-types/fixed-mortgage-v1?section=schedules', studioWith());
  const interest = await screen.findByTestId('schedule:interest');
  expect(interest).toHaveTextContent('Monthly');
  expect(interest).toHaveTextContent('No adjustment');
  expect(within(screen.getByRole('table', { name: 'Schedule types' })).getAllByRole('row', { name: /interest/ })[0]).toHaveTextContent('months');
  await u.click(screen.getByTestId('studio:nav:rules'));
  await u.click(await screen.findByTestId('rule:interestAccrued'));
  const amount = within(await screen.findByTestId('rule:interestAccrued:amount'));
  await u.click(amount.getByRole('button', { name: 'Show as text' }));
  expect(amount.getByRole('textbox')).toHaveValue('account.principal * accountType.interest.get_rate(value_date, account.principal) / 365');
  await u.click(screen.getByTestId('studio:panel:close'));
  await u.click(screen.getByRole('button', { name: 'Details of interestCapitalized' }));
  const panel = within(await screen.findByRole('dialog', { name: 'Transaction type interestCapitalized' }));
  expect(panel.getByLabelText('Operation of rule 2')).toHaveValue('Debit');
  expect(panel.getByLabelText('Position of rule 2')).toHaveValue('accrued');
  await u.click(screen.getByTestId('studio:panel:close'));
  await u.click(screen.getByTestId('studio:nav:instalment'));
  expect(await screen.findByLabelText('Solve so this position reaches zero')).toHaveValue('principal');
});

test('the balloon recipe edits its fixed instalment and an override step without JSON', async () => {
  const u = user();
  // The steps the controls below make, the last override without an id (an empty one is not sent): the engine refuses it.
  const steps = [
    { adjust_final: true, fixed: [{ amount: { source: 'fixed', value: '1234' }, at: 'first' }], from: { source: 'opened_on' }, kind: 'solve' },
    { kind: 'override', id: 'override-1', from: { source: 'opened_on' },
      change: { type: 'add_rate', tiers: [{ from: '0', to: '100000000', rate: '0.05' }, { from: '100000000', rate: '0' }] } },
    { kind: 'override', id: 'override-2', from: { source: 'opened_on' }, change: { type: 'suppress', kind: 'Schedule', name: 'accrual' } },
  ];
  const balloon = structuredClone(seeded['balloon-mortgage-v1'].revision.presentation) as Json;
  balloon.opening.steps = steps.map((step, at) => at === 2 ? (({ id, ...rest }) => rest)(step) : step);
  await openDraft(u, 'balloon-mortgage-v1', /Opening form/, studioWith({
    edits: [{ of: 'balloon-mortgage-v1', presentation: balloon, answer: problem(422, overrideWithoutId as Parameters<typeof problem>[1]) }] }));
  const panel = () => within(screen.getByRole('dialog', { name: /^Step / }));
  await u.click(await screen.findByTestId('step:0'));
  await u.selectOptions(await screen.findByLabelText('Fixed instalment position 1 for step 1'), 'first');
  await u.selectOptions(screen.getByRole('combobox', { name: 'Amount for fixed instalment 1 of step 1' }), 'Fixed value');
  fill(screen.getByLabelText('Amount for fixed instalment 1 of step 1 value'), '1234');
  await u.click(panel().getByRole('button', { name: /Close/ }));
  // A solve step switched to an override, then to the other rate table type, keeps its tier.
  await u.click(screen.getByRole('button', { name: 'Add step' }));
  await u.click(await screen.findByRole('menuitem', { name: 'Solve step' }));
  await u.click(await screen.findByTestId('step:1'));
  await u.selectOptions(await screen.findByLabelText('Kind for step 2'), 'override');
  expect(screen.getByLabelText('Id for step 2')).toHaveValue('override-1');
  await u.selectOptions(screen.getByLabelText('Change type for step 2'), 'Add rate table');
  await u.selectOptions(screen.getByRole('combobox', { name: 'Rate for tier 1 of step 2' }), 'Fixed value');
  fill(screen.getByLabelText('Rate for tier 1 of step 2 value'), '0.05');
  await u.click(screen.getByRole('button', { name: 'Add tier for step 2' }));
  expect(screen.getByLabelText('Start of tier 2 for step 2')).toHaveValue('100000000');
  await u.click(panel().getByRole('button', { name: /Close/ }));
  await u.click(screen.getByRole('button', { name: 'Add step' }));
  await u.click(await screen.findByRole('menuitem', { name: 'Override step' }));
  await u.click(await screen.findByTestId('step:2'));
  await u.selectOptions(await screen.findByLabelText('Kind for step 3'), 'advance');
  await u.selectOptions(screen.getByLabelText('Kind for step 3'), 'override');
  await u.selectOptions(screen.getByLabelText('Change type for step 3'), 'Suppress rule');
  expect(screen.getByLabelText('Id for step 3')).toHaveValue('override-2');
  await u.click(panel().getByRole('button', { name: /Close/ }));

  // The JSON section reads the same draft.
  await goTo(u, /^JSON/);
  const document: Json = JSON.parse((await screen.findByRole('region', { name: 'Presentation JSON' })).querySelector('pre')!.textContent!);
  expect(document.opening.steps).toEqual(steps);
  expect(document.opening.steps[0].fixed[0].at).toBe('first');
  expect(document.opening.steps[0].fixed[0].amount).toEqual({ source: 'fixed', value: '1234' });
  expect(document.opening.steps[1]).toMatchObject({ kind: 'override', id: 'override-1',
    change: { type: 'add_rate', tiers: [{ from: '0', to: '100000000', rate: '0.05' }, { from: '100000000' }] } });
  expect(document.opening.steps[2]).toMatchObject({ kind: 'override', id: 'override-2', change: { type: 'suppress' } });

  // An empty override id is a problem shown at the step.
  await goTo(u, /Opening form/);
  await u.click(await screen.findByTestId('step:2'));
  fill(await screen.findByLabelText('Id for step 3'), '');
  // The modal has the screen: the draft is checked once it closes, and the step shows the problem when opened again.
  await u.click(panel().getByRole('button', { name: /Close/ }));
  await u.click(screen.getByRole('button', { name: 'Validate' }));
  await u.keyboard('{Escape}');
  await u.click(await screen.findByTestId('step:2'));
  await waitFor(() => {
    const errors = Array.from(screen.getByRole('dialog', { name: /^Step / }).querySelectorAll('.field-error')).filter(error => /id/i.test(error.textContent ?? ''));
    expect(errors.length).toBeGreaterThan(0);
    expect(errors[0]).toBeVisible();
  });
});
