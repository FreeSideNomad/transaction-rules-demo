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

const tiers = (rows: object[], name = 'interest') => ({ rates: [{ name, tiers: { '2026-01-01': rows } }] }) as any;
test('an open-ended top tier reads "and above"', () => {
  const l = tiers([{ from: '10000', rate: '0.01' }]), r = tiers([{ from: '10000', rate: '0.02' }]);
  const groups = groupChanges([{ path: '/configuration/rates/0/tiers/2026-01-01/0/rate', left: '0.01', right: '0.02' }] as any, l, r);
  expect(groups[0].rates?.[0].rows).toEqual([{ tier: '10000 and above', left: '1', right: '2' }]);
});
test('an added tier is a row with only a right side, in percent', () => {
  const l = tiers([{ from: '0', to: '10000', rate: '0.01' }]);
  const r = tiers([{ from: '0', to: '10000', rate: '0.01' }, { from: '10000', rate: '0.0365' }]);
  const added = { from: '10000', rate: '0.0365' };
  const groups = groupChanges([{ path: '/configuration/rates/0/tiers/2026-01-01/1', left: null, right: added }] as any, l, r);
  expect(groups[0].rates?.[0].rows).toEqual([{ tier: '10000 and above', right: '3.65' }]);
  expect(groups[0].items).toEqual([]);
});
test('a removed tier is a row with only a left side', () => {
  const l = tiers([{ from: '0', to: '10000', rate: '0.01' }, { from: '10000', to: '20000', rate: '0.02' }]);
  const r = tiers([{ from: '0', to: '10000', rate: '0.01' }]);
  const groups = groupChanges([{ path: '/configuration/rates/0/tiers/2026-01-01/1', left: l.rates[0].tiers['2026-01-01'][1], right: null }] as any, l, r);
  expect(groups[0].rates?.[0].rows).toEqual([{ tier: '10000 – 20000', left: '2' }]);
});
test('an added date lists its tiers', () => {
  const l = { rates: [{ name: 'interest', tiers: {} }] } as any;
  const dated = [{ from: '0', to: '5', rate: '0.05' }, { from: '5', rate: '0.06' }];
  const r = { rates: [{ name: 'interest', tiers: { '2027-01-01': dated } }] } as any;
  const groups = groupChanges([{ path: '/configuration/rates/0/tiers/2027-01-01', left: null, right: dated }] as any, l, r);
  expect(groups[0].rates).toEqual([{ table: 'interest', date: '2027-01-01', rows: [{ tier: '0 – 5', right: '5' }, { tier: '5 and above', right: '6' }] }]);
});
test('a table without a name falls back to its place', () => {
  const l = tiers([{ from: '0', to: '1', rate: '0.01' }], null as any), r = tiers([{ from: '0', to: '1', rate: '0.02' }], null as any);
  const groups = groupChanges([{ path: '/configuration/rates/0/tiers/2026-01-01/0/rate', left: '0.01', right: '0.02' }] as any, l, r);
  expect(groups[0].rates?.[0].table).toBe('rate table 1');
});
test('a rate that is not a decimal is shown as typed', () => {
  const l = tiers([{ from: '0', to: '1', rate: 'x' }]), r = tiers([{ from: '0', to: '1', rate: '0.02' }]);
  const groups = groupChanges([{ path: '/configuration/rates/0/tiers/2026-01-01/0/rate', left: 'x', right: '0.02' }] as any, l, r);
  expect(groups[0].rates?.[0].rows).toEqual([{ tier: '0 – 1', left: 'x', right: '2' }]);
});
