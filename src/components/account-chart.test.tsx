import { expect, test } from 'bun:test';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AccountChart } from './account-chart';
import { ConfiguredAccountDetail } from './configured-accounts';
import { fakeApi, fixture } from '../test/fake-api';
import type { AccountChart as Chart } from '../account-api';
import cardAccount from '../test/fixtures/account-credit-card.json';
import cardChart from '../test/fixtures/chart-credit-card.json';
import loanChart from '../test/fixtures/chart-personal-loan.json';
import forecastChart from '../test/fixtures/chart-fixed-mortgage-forecast.json';
import savingsForecast from '../test/fixtures/account-tiered-savings-forecast.json';
import savingsForecastChart from '../test/fixtures/chart-tiered-savings-forecast.json';

const chartOf = (json: unknown) => fixture<Chart>(json);
// The chart's own ids are data-testid, not the data-tour anchors Testing Library's test id is set to.
const byId = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`)!;
const group = () => within(byId('account-chart')).getByRole('group');
/** The overview page's chart is behind a feature toggle: on, as e2e/fixtures.ts enableCharts does. */
const chartsOn = () => localStorage.setItem('feature.charts', '1');

test('a card chart ends today and has a limit', async () => {
  chartsOn();
  const api = fakeApi({
    'GET /accounts/{id}': ({ params }) => { expect(params.id).toBe('credit-card'); return fixture(cardAccount); },
    'GET /accounts/{id}/chart': ({ params }) => { expect(params.id).toBe('credit-card'); return fixture(cardChart); },
  });
  render(<ConfiguredAccountDetail id="credit-card" api={api} />);
  await waitFor(() => expect(byId('account-chart')).not.toBeNull());
  const chart = byId('account-chart');
  expect(within(chart).getByRole('group')).not.toHaveAttribute('aria-label', expect.stringMatching(/Projected/));
  expect(chart).toHaveTextContent('Limit');
});

// The seeded certificate of deposit matured before the business date, so it has no projected
// points; the personal loan matures on 2027-01-15, after it.
test('the table lists every point', async () => {
  const user = userEvent.setup({ delay: null });
  render(<AccountChart id="personal-loan" chart={chartOf(loanChart)} currency="USD" live hasSchedule />);
  const chart = byId('account-chart');
  await user.click(within(chart).getByRole('button', { name: 'Show as table' }));
  const table = within(chart).getByRole('table');
  expect(within(table).getAllByRole('row')[1]).toHaveTextContent('Posted');
  expect(table).toHaveTextContent('Projected');
  expect(within(table).getAllByRole('row')).toHaveLength(loanChart.points.length + 1);
});

test('a forecast chart shows values without jumping, and an open-ended forecast has none', async () => {
  const user = userEvent.setup({ delay: null });
  chartsOn();
  const before = window.location.href;
  const { unmount } = render(<AccountChart id="fixed-mortgage-forecast" chart={chartOf(forecastChart)} currency="USD" live={false} hasSchedule={false} />);
  const img = group();
  expect(img).toHaveAttribute('aria-label', expect.stringMatching(/Projected/));
  expect(img).not.toHaveClass('chart-navigable');
  img.focus();
  await user.keyboard('{ArrowRight}');
  expect(byId('chart-live')).toHaveTextContent('Projected');
  await user.keyboard('{Enter}');
  await user.click(img);
  // A click at the chart's drawn centre, by a real pointer, is checked in e2e/account-chart.spec.ts.
  expect(window.location.href).toBe(before);
  unmount();

  // The open-ended forecast account has a chart of its opening point alone: the page draws none.
  let asked = false;
  const api = fakeApi({
    'GET /accounts/{id}': ({ params }) => { expect(params.id).toBe('tiered-savings-forecast'); return fixture(savingsForecast); },
    'GET /accounts/{id}/chart': ({ params }) => {
      expect(params.id).toBe('tiered-savings-forecast');
      asked = true;
      return fixture(savingsForecastChart);
    },
  });
  const { container } = render(<ConfiguredAccountDetail id="tiered-savings-forecast" api={api} />);
  expect(await screen.findByRole('heading', { level: 1 })).toBeVisible();
  expect(screen.getByTestId('nav:history')).toHaveTextContent(/^Forecast$/);
  await waitFor(() => expect(asked).toBe(true));
  await waitFor(() => expect(container.querySelector('.chart-skeleton')).toBeNull());
  expect(byId('account-chart')).toBeNull();
  expect(container.querySelector('.account-chart-panel')).toBeNull();
});

test('a live chart points at what it leads to', async () => {
  const user = userEvent.setup({ delay: null });
  render(<AccountChart id="personal-loan" chart={chartOf(loanChart)} currency="USD" live hasSchedule />);
  const img = group();
  img.focus();
  await user.keyboard('{ArrowRight}');
  expect(img).toHaveClass('chart-navigable');
});

test('the chart is one labelled group and announces the active point in a persistent live region', async () => {
  const user = userEvent.setup({ delay: null });
  render(<AccountChart id="personal-loan" chart={chartOf(loanChart)} currency="USD" live hasSchedule />);
  const chart = byId('account-chart');
  expect(within(chart).getByRole('group')).toHaveAttribute('aria-roledescription', 'chart');
  const live = byId('chart-live');
  expect(live).toHaveTextContent(/^$/);
  group().focus();
  await user.keyboard('{ArrowRight}');
  expect(live).toHaveTextContent('Projected');
  expect(chart.querySelector('.chart-tooltip')).toHaveAttribute('aria-hidden', 'true');
});
