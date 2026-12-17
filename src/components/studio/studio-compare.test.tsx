import { expect, test } from 'bun:test';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { fixture, problem } from '../../test/fake-api';
import { comparing } from '../../test/comparison-api';
import { fill } from '../../test/fill';
import { renderStudio } from '../../test/render';
import { revisions, storedDescribe, studioApi } from '../../test/studio-api';
import fixedMortgage from '../../test/fixtures/account-type-fixed-mortgage-v1.json';
import tieredSavings from '../../test/fixtures/account-type-tiered-savings-v2.json';
import unchangedDraft from '../../test/fixtures/comparison-fixed-mortgage-unchanged-draft.json';
import raisedDraft from '../../test/fixtures/comparison-tiered-savings-rate-raised-draft.json';
import { studioDrivers } from './tour-drivers';

// Tour anchors are data-tour attributes; the preload makes them Testing Library's test ids.
const at = (key: string) => screen.findByTestId(key);

test('a side that cannot load shows its error and the other side still renders', async () => {
  const user = userEvent.setup({ delay: null });
  renderStudio('#/studio/compare?left=tiered-savings-v2&right=nope', studioApi({
    'GET /account-type-revisions/{revision}': ({ params }) => {
      if (params.revision === 'nope') return problem(404, { code: 'not_found', detail: 'There is no such revision.' }) as never;
      return fixture((revisions as Record<string, unknown>)[params.revision]);
    },
  }));
  expect(await at('compare:side:right')).toHaveTextContent('That revision is unavailable.');
  expect(await at('compare:side:left')).toHaveTextContent('Revision 1');
  const form = await at('compare:form');
  expect(form).toBeVisible();
  expect(await at('compare:diff')).toBeVisible();
  fill(within(form).getByLabelText('Initial deposit'), '25000');
  await user.click(await at('compare:run'));
  await waitFor(() => expect(screen.getAllByRole('alert').filter(alert => /cannot be run/.test(alert.textContent ?? ''))).toHaveLength(1));
});

test('each side shows its payment amounts even when they are equal, and a new run date clears the result', async () => {
  const user = userEvent.setup({ delay: null });
  renderStudio('#/studio/account-types/fixed-mortgage-v1/edit', studioApi({
    'POST /account-type-comparisons': comparing({
      left: 'fixed-mortgage-v1',
      right: { draft: { configuration: fixedMortgage.configuration, presentation: fixedMortgage.presentation } },
      form: { mode: 'live', opened_on: '2027-01-01', currency: 'USD', values: { loan_amount: '200000', term_years: '30' } },
      through: '2027-02-01',
    }, unchangedDraft),
  }));
  await waitFor(() => expect(window.location.hash).toMatch(/drafts\//));
  await user.click(await at('studio:compare'));
  const form = within(await at('compare:form'));
  fill(form.getByLabelText('Opening date'), '2027-01-01');
  fill(form.getByLabelText('Loan amount'), '200000');
  fill(await at('compare:through'), '2027-02-01');
  await user.click(await at('compare:run'));
  // An unchanged draft: the payments are the same on both sides, so there is no difference to list, but the amounts are shown.
  for (const side of ['left', 'right']) {
    const payments = await within(await at(`compare:side:${side}`)).findByRole('list', { name: 'Payments' });
    expect(payments).toHaveTextContent('Next payment');
    expect(payments).toHaveTextContent('Total of payments');
    expect(payments).toHaveTextContent(/\d/);
  }
  // The result belongs to the inputs it was run with: changing the date discards it.
  fill(await at('compare:through'), '2027-03-01');
  await waitFor(() => expect(screen.queryAllByRole('list', { name: 'Payments' })).toHaveLength(0));
});

test('compare runs from the draft workspace and the form shows what was run', async () => {
  const form = { mode: 'live', opened_on: '2027-01-01', currency: 'USD', values: { initial_deposit: '25000', margin_percent: '0' } } as const;
  const configuration = JSON.parse(JSON.stringify(tieredSavings.configuration));
  configuration.rates[0].tiers['2026-01-01'][1].rate = '0.0465';
  renderStudio('#/studio/account-types/tiered-savings-v2/rates', studioApi({
    // The edited configuration's checks never answer here: the test is about the comparison.
    'POST /account-type-validations': ({ body }) => {
      if (JSON.stringify(body.configuration) !== JSON.stringify(tieredSavings.configuration)) return new Promise(() => undefined) as never;
      return storedDescribe(body as never);
    },
    'POST /account-type-comparisons': comparing({
      left: 'tiered-savings-v2',
      right: { draft: { configuration, presentation: tieredSavings.presentation } },
      form, through: '2027-01-31',
    }, raisedDraft),
  }));
  await at('rate:interest');
  await studioDrivers.setRateTier('interest', '2026-01-01', 2, 'rate', '4.65');
  await studioDrivers.compare(form, '2027-01-31');
  expect(window.location.hash).toMatch(/compare/);
  expect(within(await at('compare:form')).getByLabelText('Initial deposit')).toHaveValue('25000');
  expect(await at('compare:through')).toHaveValue('2027-01-31');
  expect(await at('compare:diff')).toHaveTextContent('4.65');
});
