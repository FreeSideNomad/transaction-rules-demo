import { expect, test } from 'bun:test';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { fill } from '../../test/fill';
import { renderStudio } from '../../test/render';
import { studioWith } from '../../test/studio-more';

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
  expect(bar.getByTestId('studio:draft-state')).not.toHaveTextContent(/^Valid$/);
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
