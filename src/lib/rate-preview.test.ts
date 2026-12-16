import { expect, test } from 'bun:test';
import { ratePreview } from './rate-preview';

const table = { name: 'interest', versions: [
  { date: '2026-01-01', tiers: [{ from: '0', to: '10000', percent: '1.825' }, { from: '10000', to: '1000000', percent: '3.65' }] },
  { date: '2027-01-01', tiers: [{ from: '0', to: '10000', percent: '2' }, { from: '10000', to: '1000000', percent: '3.65' }] }] };

test('picks the latest effective date on or before the date, then the tier', () => {
  expect(ratePreview(table, '25000', '2027-03-01')).toEqual({ date: '2027-01-01', tier: 2, percent: '3.65' });
  expect(ratePreview(table, '500', '2026-06-01')).toEqual({ date: '2026-01-01', tier: 1, percent: '1.825' });
  expect(ratePreview(table, '10000', '2026-06-01')?.tier).toBe(2);
});

test('nothing before the first date or for bad input', () => {
  expect(ratePreview(table, '1', '2025-12-31')).toBeUndefined();
  expect(ratePreview(table, 'abc', '2026-06-01')).toBeUndefined();
});
