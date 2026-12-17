import { expect, test } from 'bun:test';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { fill } from '../../test/fill';
import { renderStudio } from '../../test/render';
import { studioWith } from '../../test/studio-more';
import { screen, waitFor, within } from '@testing-library/react';
import { pending } from '../../test/fake-api';
import { storedDescribe, studioApi } from '../../test/studio-api';
import tieredSavings from '../../test/fixtures/account-type-tiered-savings-v2.json';

test('a half-typed tier is marked in its cell, counted once, listed in the draft bar and holds Publish back, and an open-ended top tier is reported in place', async () => {
  const user = userEvent.setup({ delay: null });
  renderStudio('#/studio/account-types/tiered-savings-v2/rates', studioWith());
  const card = within(await screen.findByTestId('rate:interest'));
  const rate = card.getByTestId('rate:interest:tier:1:rate');
  fill(rate, 'abc');
  await user.type(rate, '{Enter}');
  expect(rate).toHaveAttribute('aria-invalid', 'true');
  expect(card.getByTestId('rate:interest:tier:2:rate')).not.toHaveAttribute('aria-invalid', 'true');
  const bar = within(screen.getByRole('region', { name: 'Draft actions' }));
  expect(bar.getByRole('button', { name: '1 problem' })).toBeVisible();
  expect(bar.getByTestId('studio:draft-state')).toHaveTextContent('1 problem');
  expect(screen.getByTestId('studio:nav:rates')).toHaveTextContent('1 problem');
  expect(card.getByRole('alert')).toHaveTextContent('Enter a number.');
  expect(screen.getByTestId('studio:publish')).toBeDisabled();
  await user.click(bar.getByRole('button', { name: '1 problem' }));
  expect(await screen.findByLabelText('Problems')).toHaveTextContent('tier 1');
  // An open-ended top tier is reported in place too.
  await user.keyboard('{Escape}');
  const to = card.getByTestId('rate:interest:tier:2:to');
  fill(to, '');
  await user.type(to, '{Enter}');
  expect(card.getByRole('alert')).toHaveTextContent('tier 2');
});



// Tour anchors are data-tour attributes; the preload makes them Testing Library's test ids.
const at = (key: string) => screen.findByTestId(key);

test('an edit draft compares the preview with the revision it was made from', async () => {
  const user = userEvent.setup({ delay: null });
  renderStudio('#/studio/account-types/tiered-savings-v2/rates', studioApi({
    // The edited rate's check never answers here: the test is about the preview, which the screen works out itself.
    'POST /account-type-validations': ({ body }) => {
      if (JSON.stringify(body.configuration) !== JSON.stringify(tieredSavings.configuration)) return pending();
      return storedDescribe(body as never);
    },
  }));
  await waitFor(() => expect(window.location.hash).toMatch(/drafts\/[0-9a-f]+\/rates$/));
  await at('rate:interest');
  const rate = await at('rate:interest:tier:1:rate');
  await user.click(rate);
  fill(rate, '2');
  await user.keyboard('{Enter}');
  const preview = await at('rate:interest:preview');
  fill(within(preview).getByLabelText('On date'), '2026-06-01');
  expect(await within(preview).findByText(/Tier 1 applies: 2% a year/)).toBeVisible();
  expect(preview).toHaveTextContent('Revision 1 on that date: 1.825%');
});
