import { expect, test } from 'bun:test';
import { settingNumber, whole } from './overview-values';

test('a whole-number setting takes digits, is removed when cleared, and refuses a minus sign or a fraction', () => {
  expect(settingNumber('30')).toBe(30);
  expect(settingNumber(' 7 ')).toBe(7);
  expect(settingNumber('')).toBeNull();
  expect(settingNumber('  ')).toBeNull();
  expect(settingNumber('-5')).toBeUndefined();
  expect(settingNumber('1.5')).toBeUndefined();
  expect(settingNumber('ten')).toBeUndefined();
  expect(whole('')).toBeUndefined();
});
