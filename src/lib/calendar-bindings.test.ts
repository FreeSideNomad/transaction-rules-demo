import { describe, expect, test } from 'bun:test';
import { bindParam } from './calendar-bindings';

describe('bindParam', () => {
  test('reads bind from the hash query', () => {
    expect(bindParam('#/studio/account-types/x/edit?bind=abc')).toBe('abc');
  });
  test('is undefined when absent or empty', () => {
    expect(bindParam('#/studio/account-types/x/edit')).toBeUndefined();
    expect(bindParam('#/studio/account-types/x/edit?bind=')).toBeUndefined();
  });
});
