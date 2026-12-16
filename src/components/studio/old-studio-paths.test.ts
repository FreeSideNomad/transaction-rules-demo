import { describe, expect, test } from 'bun:test';
import { isOldStudioPath } from './old-studio-paths';
import { parseStudioRoute } from './studio-routes';

describe('isOldStudioPath', () => {
  test.each([
    'studio/account-types', 'studio/account-types/new', 'studio/account-types/abc', 'studio/account-types/abc/edit',
    'studio/account-types/abc/rates', 'studio/account-types/new/edit', 'studio/compare', 'studio/calendars', 'studio/calendars/abc',
  ])('%s is a Studio path', path => expect(isOldStudioPath(path)).toBe(true));

  test.each([
    'studio', 'studio/xyz', 'studio/drafts', 'studio/drafts/x', 'studio/drafts/x/compare', 'studio/_primitives',
    'studio/account-types/abc/terms', 'studio/account-types/abc/a/b', 'studio/account-types/abc/edit/x',
    'studio/account-types//edit', 'studio/compare/x', 'studio/calendars/abc/x', 'studio/account-types/new/x',
  ])('%s falls through to the pages lookup', path => expect(isOldStudioPath(path)).toBe(false));
});

// What main's route parser made of each path the old Studio knew, so the switch-off build still lands on the same page.
describe('old Studio paths parse as they did on main', () => {
  const parse = (path: string, query = '') => parseStudioRoute(path, new URLSearchParams(query));
  test.each([
    ['studio/account-types', '', { page: 'catalog' }],
    ['studio/account-types/new', '', { page: 'legacy-new' }],
    ['studio/account-types/new/edit', '', { page: 'catalog' }],
    ['studio/account-types/abc', '', { page: 'revision', revision: 'abc', section: 'overview' }],
    ['studio/account-types/abc/edit', '', { page: 'legacy-edit', revision: 'abc', section: 'overview' }],
    ['studio/account-types/abc/rates', '', { page: 'legacy-edit', revision: 'abc', section: 'rates' }],
    ['studio/account-types/a%20b/rates', '', { page: 'legacy-edit', revision: 'a b', section: 'rates' }],
    ['studio/account-types/%E0%A4%A', '', { page: 'catalog' }],
    ['studio/compare', 'left=a&right=b', { page: 'compare', left: 'a', right: 'b' }],
    ['studio/compare', 'left=a', { page: 'catalog' }],
    ['studio/calendars', '', { page: 'calendars' }],
    ['studio/calendars/c1', '', { page: 'calendar', revision: 'c1' }],
    ['studio/calendars/%E0%A4%A', '', { page: 'calendars' }],
  ])('%s?%s', (path, query, route) => {
    expect(isOldStudioPath(path)).toBe(true);
    expect(parse(path, query)).toEqual(route as any);
  });
});
