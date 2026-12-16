import { expect, test } from 'bun:test';
import { groupChanges } from './change-groups';
const left = { rates: [{ name: 'interest', tiers: { '2026-01-01': [{ from: '0', to: '10000', rate: '0.01825' }] } }] } as any;
const right = { rates: [{ name: 'interest', tiers: { '2026-01-01': [{ from: '0', to: '10000', rate: '0.02' }] } }] } as any;
test('rate changes become tier tables in percent', () => {
  const groups = groupChanges([{ path: '/configuration/rates/0/tiers/2026-01-01/0/rate', left: '0.01825', right: '0.02' }] as any, left, right);
  expect(groups[0].section).toBe('rates');
  expect(groups[0].rates?.[0]).toEqual({ table: 'interest', date: '2026-01-01', rows: [{ tier: '0 – 10000', left: '1.825', right: '2' }] });
});
test('other changes keep a readable label', () => {
  const groups = groupChanges([{ path: '/presentation/account_type/label', left: 'A', right: 'B' }] as any, left, left);
  expect(groups).toEqual([{ section: 'overview', title: 'Overview', items: [{ path: '/presentation/account_type/label', left: 'A', right: 'B', label: 'Account type label' }] }]);
});
