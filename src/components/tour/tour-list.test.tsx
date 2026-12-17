import { expect, test } from 'bun:test';
import { render, screen, within } from '@testing-library/react';
import { TourList } from './tour-list';
import { fakeApi, fixture } from '../../test/fake-api';
import { renderStudio } from '../../test/render';
import type { TourSummary } from '../../account-api';
import tours from '../../test/fixtures/tours.json';

// The engine's own answer (engine/src/tests/ui_fixtures.rs), in the order it lists the tours.
const api = () => fakeApi({ 'GET /tours': () => fixture<TourSummary[]>(tours) });
const titles = (root: HTMLElement) => Array.from(root.querySelectorAll('.tour-list strong')).map(item => item.textContent);

test('the tour list offers every tour in order, account tours first', async () => {
  const { container } = render(<TourList api={api()} />);
  await screen.findByRole('heading', { name: 'Use an account' });
  expect(titles(container)).toEqual([/Back-value a deposit/, /Change a mortgage's future/, /Waive a late fee/,
    /Build a savings account/, /Build a term loan/].map(pattern => expect.stringMatching(pattern)));
});

test('the tour list groups account and studio tours', async () => {
  const { container } = render(<TourList api={api()} />);
  await screen.findByRole('heading', { name: 'Use an account' });
  const list = container.querySelector<HTMLElement>('#guided-tour')!;
  expect(within(list).getByRole('heading', { name: 'Use an account' })).toBeVisible();
  expect(within(list).getByRole('heading', { name: 'Build a product' })).toBeVisible();
  const use = within(list).getByRole('region', { name: 'Use an account' });
  expect(within(use).getAllByRole('button', { name: /^Start / })).toHaveLength(3);
  expect(titles(use)).toEqual([expect.stringMatching(/Back-value a deposit/), expect.stringMatching(/Change a mortgage's future/),
    expect.stringMatching(/Waive a late fee/)]);
  const build = within(list).getByRole('region', { name: 'Build a product' });
  expect(within(build).getAllByRole('button', { name: /^Start / })).toHaveLength(2);
  expect(within(build).getByRole('button', { name: 'Start Build a savings account' })).toBeVisible();
  expect(within(build).getByRole('button', { name: 'Start Build a term loan' })).toBeVisible();
});

test('the Studio catalog offers the studio tours and no account tour', async () => {
  const studio = fakeApi({
    'GET /tours': () => fixture<TourSummary[]>(tours),
    'GET /account-type-revisions': () => [],
    'GET /accounts': () => [],
  });
  renderStudio('#/studio/account-types', studio);
  const card = within(await screen.findByRole('region', { name: 'Build a product, step by step' }));
  expect(await card.findByRole('button', { name: 'Start Build a savings account' })).toBeVisible();
  expect(card.queryByRole('button', { name: 'Start Back-value a deposit' })).toBeNull();
  // The catalog card lists one kind, so it has no group headings.
  expect(card.queryAllByRole('heading', { level: 3 })).toHaveLength(0);
  expect(card.getByRole('button', { name: 'Start Build a term loan' })).toBeVisible();
});
