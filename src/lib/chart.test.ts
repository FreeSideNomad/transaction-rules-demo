import { expect, test } from 'bun:test';
import { businessIndex, chartSummary, clickTarget, compactTick, drawable, extent, nearestIndex, niceTicks, periodStart } from './chart';
import type { AccountChart } from '../account-api';

const chart: AccountChart = {
  businessDate: '2026-12-31', granularity: 'year', scales: 'shared',
  series: [
    { id: 'principal', label: 'Principal repaid', kind: 'area', below: false },
    { id: 'payments', label: 'Payments', kind: 'area', below: true },
    { id: 'balance', label: 'Balance', kind: 'line' },
  ],
  points: [
    { date: '2026-01-15', projected: false, values: { principal: '0', payments: '0', balance: '500000' } },
    { date: '2026-12-31', projected: false, values: { principal: '7311.2', payments: '1200', balance: '492688.8' } },
    { date: '2027-12-31', projected: true, values: { principal: '15000', payments: '2400', balance: '485000' } },
  ],
};

test('compact ticks', () => {
  expect(compactTick(0)).toBe('0');
  expect(compactTick(950)).toBe('950');
  expect(compactTick(120000)).toBe('120k');
  expect(compactTick(1_250_000)).toBe('1.25m');
  expect(compactTick(-2400)).toBe('-2.4k');
});

test('a shared scale spans stacked areas, areas below zero and lines', () => {
  expect(extent(chart, 'left')).toEqual([-2400, 500000]);
});

test('separate scales put areas left and lines right', () => {
  const separate = { ...chart, scales: 'separate' as const };
  expect(extent(separate, 'left')).toEqual([-2400, 15000]);
  expect(extent(separate, 'right')).toEqual([0, 500000]);
});

test('the nearest point snaps by distance', () => {
  expect(nearestIndex([0, 100, 200], 140)).toBe(1);
  expect(nearestIndex([0, 100, 200], 160)).toBe(2);
});

test('a period starts the day after the previous point', () => {
  expect(periodStart(chart, 0)).toBe('2026-01-15');
  expect(periodStart(chart, 2)).toBe('2027-01-01');
});

test('posted points open the ledger for their period and projected points the schedule', () => {
  const live = { live: true, hasSchedule: true };
  expect(clickTarget('m1', chart, 1, live)).toBe('#/accounts/detail/m1?from=2026-01-16&to=2026-12-31');
  expect(clickTarget('m1', chart, 2, live)).toBe('#/accounts/detail/m1/schedule?at=2027-01-01');
  expect(clickTarget('m1', chart, 2, { live: true, hasSchedule: false })).toBeUndefined();
});

test('a forecast account has no ledger or schedule to jump to', () => {
  const forecast = { ...chart, businessDate: null, points: chart.points.map((p, i) => ({ ...p, projected: i > 0 })) };
  for (const index of [0, 1, 2]) expect(clickTarget('f1', forecast, index, { live: false, hasSchedule: true })).toBeUndefined();
});

test('a chart needs two points to draw', () => {
  expect(drawable(chart)).toBe(true);
  expect(drawable({ ...chart, points: chart.points.slice(0, 1) })).toBe(false);
  expect(drawable({ ...chart, points: [] })).toBe(false);
});

test('the business-date index is the last posted point, or the opening for a forecast', () => {
  expect(businessIndex(chart)).toBe(1);
  const forecast = { ...chart, businessDate: null, points: chart.points.map((p, i) => ({ ...p, projected: i > 0 })) };
  expect(businessIndex(forecast)).toBe(0);
});

test('the summary names each series at the business date and the projection end', () => {
  expect(chartSummary(chart, 'USD')).toBe(
    'Principal repaid USD 7,311.20, Payments USD 1,200.00, Balance USD 492,688.80 to 2026-12-31. Projected to 2027-12-31.');
});

test('the summary stops after the business date without projected points', () => {
  const posted = { ...chart, points: chart.points.slice(0, 2) };
  expect(chartSummary(posted, 'USD')).toBe(
    'Principal repaid USD 7,311.20, Payments USD 1,200.00, Balance USD 492,688.80 to 2026-12-31.');
});

test('the summary skips the limit series', () => {
  const limited = { ...chart, series: [...chart.series, { id: 'cap', label: 'Limit', kind: 'limit' as const }] };
  expect(chartSummary(limited, 'USD')).not.toContain('Limit');
});

test('axis ticks are round numbers that cover the range', () => {
  expect(niceTicks([0, 994_236.91])).toEqual([0, 250_000, 500_000, 750_000, 1_000_000]);
  expect(niceTicks([-2400, 5000])).toEqual([-4000, -2000, 0, 2000, 4000, 6000]);
  expect(niceTicks([0, 0])).toEqual([0, 0.25]);
  expect(niceTicks([0, 100])).toEqual([0, 25, 50, 75, 100]);
});
