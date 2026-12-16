import { expect, test } from 'bun:test';
import { parseStudioRoute, studioPaths } from './studio-routes';

const parse = (hash: string) => {
  const [p, q = ''] = hash.replace(/^#\//, '').split('?');
  return parseStudioRoute(p, new URLSearchParams(q));
};

test.each([
  ['#/studio/account-types', { page: 'catalog' }],
  ['#/studio/account-types/tiered-savings-v2', { page: 'revision', revision: 'tiered-savings-v2', section: 'overview' }],
  ['#/studio/account-types/tiered-savings-v2/rates', { page: 'legacy-edit', revision: 'tiered-savings-v2', section: 'rates' }],
  ['#/studio/account-types/tiered-savings-v2/edit', { page: 'legacy-edit', revision: 'tiered-savings-v2', section: 'overview' }],
  ['#/studio/account-types/new', { page: 'legacy-new' }],
  ['#/studio/account-types/r1?section=schedules', { page: 'revision', revision: 'r1', section: 'schedules' }],
  ['#/studio/drafts/abc', { page: 'draft', draft: 'abc', section: 'overview' }],
  ['#/studio/drafts/abc/rules', { page: 'draft', draft: 'abc', section: 'rules' }],
  ['#/studio/drafts/abc/compare?against=r1', { page: 'draft-compare', draft: 'abc', against: 'r1' }],
  ['#/studio/compare?left=a&right=b', { page: 'compare', left: 'a', right: 'b' }],
  ['#/studio/compare?left=a', { page: 'catalog' }],
  ['#/studio/calendars', { page: 'calendars' }], ['#/studio/calendars/c%201', { page: 'calendar', revision: 'c 1' }],
  ['#/studio/account-types/%E0%A4%A', { page: 'catalog' }],
  ['#/accounts', undefined],
  ['#/studio/account-types/r1?section=rates', { page: 'revision', revision: 'r1', section: 'rates' }],
  ['#/studio/account-types/r1?section=bogus', { page: 'revision', revision: 'r1', section: 'overview' }],
  ['#/studio/account-types/r1/', { page: 'revision', revision: 'r1', section: 'overview' }],
  ['#/studio/account-types/r1/bogus', { page: 'revision', revision: 'r1', section: 'overview' }],
  ['#/studio/account-types/r1/rules?section=schedules', { page: 'revision', revision: 'r1', section: 'schedules' }],
  ['#/studio/drafts/abc/', { page: 'draft', draft: 'abc', section: 'overview' }],
  ['#/studio/account-types/new/x', { page: 'catalog' }],
  ['#/studio/account-types/new/edit', { page: 'catalog' }],
  ['#/studio/account-types/a%20b/rates', { page: 'legacy-edit', revision: 'a b', section: 'rates' }],
  ['#/studio/xyz', { page: 'catalog' }],
  ['#/studio/_primitives', { page: 'catalog' }],
  ['#/studio/drafts/%E0%A4%A', { page: 'catalog' }],
  ['#/studio/calendars/%E0%A4%A', { page: 'calendars' }],
  ['#/studio/drafts/abc/compare?against=', { page: 'draft-compare', draft: 'abc' }],
])('%s', (hash, route) => expect(parse(hash)).toEqual(route as any));

test('builders round-trip', () => {
  expect(parse(studioPaths.revision('a/b', 'rates'))).toEqual({ page: 'revision', revision: 'a/b', section: 'rates' });
  expect(parse(studioPaths.draftCompare('d', 'r 1'))).toEqual({ page: 'draft-compare', draft: 'd', against: 'r 1' });
});
test('a bare revision path has no section', () => {
  expect(studioPaths.revision('r1')).toBe('#/studio/account-types/r1');
  expect(studioPaths.revision('r1', 'overview')).toBe('#/studio/account-types/r1');
  expect(studioPaths.revision('r1', 'rules')).toBe('#/studio/account-types/r1?section=rules');
});
test('a published notice rides in the query next to the section', () => {
  expect(parse('#/studio/account-types/r1?published=1')).toEqual({ page: 'revision', revision: 'r1', section: 'overview', published: true });
  expect(parse('#/studio/account-types/r1?section=rates&published=1')).toEqual({ page: 'revision', revision: 'r1', section: 'rates', published: true });
  expect(parse('#/studio/account-types/r1?published=1&section=rates')).toEqual({ page: 'revision', revision: 'r1', section: 'rates', published: true });
});
