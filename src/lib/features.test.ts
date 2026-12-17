import { expect, test } from 'bun:test';
import { chartsEnabled, featureDefaults } from './features';

function store(initial?: string) {
  const items = new Map<string, string>(initial === undefined ? [] : [['feature.charts', initial]]);
  return { items, getItem: (key: string) => items.get(key) ?? null, setItem: (key: string, value: string) => { items.set(key, value); } };
}
const at = (search: string, hash = '#/accounts/detail/fixed-mortgage') => ({ search, hash });

test('charts are off by default', () => {
  expect(featureDefaults.charts).toBe(false);
  expect(chartsEnabled(at(''), store())).toBe(false);
  expect(chartsEnabled(undefined, undefined)).toBe(false);
});

test('charts=1 in the query turns them on and is saved for later pages', () => {
  const saved = store();
  expect(chartsEnabled(at('?charts=1'), saved)).toBe(true);
  expect(saved.items.get('feature.charts')).toBe('1');
  expect(chartsEnabled(at(''), saved)).toBe(true);
});

test('charts=1 in the hash route query works too', () => {
  const saved = store();
  expect(chartsEnabled(at('', '#/accounts/detail/fixed-mortgage?from=2026-01-01&charts=1'), saved)).toBe(true);
  expect(saved.items.get('feature.charts')).toBe('1');
});

test('charts=0 turns a saved choice off', () => {
  const saved = store('1');
  expect(chartsEnabled(at('?charts=0'), saved)).toBe(false);
  expect(saved.items.get('feature.charts')).toBe('0');
  expect(chartsEnabled(at(''), saved)).toBe(false);
});

test('the query before the hash wins over the hash query, and both over the saved choice', () => {
  expect(chartsEnabled(at('?charts=0', '#/x?charts=1'), store('1'))).toBe(false);
  expect(chartsEnabled(at('?charts=1', '#/x?charts=0'), store('0'))).toBe(true);
  expect(chartsEnabled(at('', '#/x?charts=0'), store('1'))).toBe(false);
});

test('an unknown value is ignored, and a refusing storage falls back to the URL or the default', () => {
  expect(chartsEnabled(at('?charts=yes'), store('1'))).toBe(true);
  const refusing = { getItem: () => { throw new Error('denied'); }, setItem: () => { throw new Error('denied'); } };
  expect(chartsEnabled(at('?charts=1'), refusing)).toBe(true);
  expect(chartsEnabled(at(''), refusing)).toBe(false);
});
