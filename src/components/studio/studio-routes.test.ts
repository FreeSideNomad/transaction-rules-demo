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
  ['#/studio/account-types/r1/schedules', { page: 'revision', revision: 'r1', section: 'schedules' }],
  ['#/studio/drafts/abc', { page: 'draft', draft: 'abc', section: 'overview' }],
  ['#/studio/drafts/abc/rules', { page: 'draft', draft: 'abc', section: 'rules' }],
  ['#/studio/drafts/abc/compare?against=r1', { page: 'draft-compare', draft: 'abc', against: 'r1' }],
  ['#/studio/compare?left=a&right=b', { page: 'compare', left: 'a', right: 'b' }],
  ['#/studio/compare?left=a', { page: 'catalog' }],
  ['#/studio/calendars', { page: 'calendars' }], ['#/studio/calendars/c%201', { page: 'calendar', revision: 'c 1' }],
  ['#/studio/account-types/%E0%A4%A', { page: 'catalog' }],
  ['#/accounts', undefined],
])('%s', (hash, route) => expect(parse(hash)).toEqual(route as any));

test('builders round-trip', () => {
  expect(parse(studioPaths.revision('a/b', 'schedules'))).toEqual({ page: 'revision', revision: 'a/b', section: 'schedules' });
  expect(parse(studioPaths.draftCompare('d', 'r 1'))).toEqual({ page: 'draft-compare', draft: 'd', against: 'r 1' });
});
