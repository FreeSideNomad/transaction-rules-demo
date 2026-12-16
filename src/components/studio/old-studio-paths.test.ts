import { describe, expect, test } from 'bun:test';
import { isOldStudioPath } from './old-studio-paths';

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
