import { expect, test } from 'bun:test';
import { confirmWaiting, publishBlocked } from './publish-gate';

const valid = { state: 'valid' as const, diagnostics: [] };
const edit = { origin: 'edit', base_revision: 'r1' } as any;

test('Confirm waits until the name check has succeeded, not merely finished', () => {
  expect(confirmWaiting(undefined, 'checking')).toBe('Checking the name…');
  expect(confirmWaiting(undefined, 'failed')).toContain("couldn't be checked");
  expect(confirmWaiting(undefined, 'ok')).toBeUndefined();
});
test('the bar\'s reason comes first in the dialog too', () => {
  expect(confirmWaiting('Checking the draft…', 'ok')).toBe('Checking the draft…');
  expect(confirmWaiting('Fix the problems before publishing.', 'failed')).toBe('Fix the problems before publishing.');
});
test('one check serves the bar and the dialog', () => {
  const base = {} as any;
  expect(publishBlocked({ baseMissing: false, validation: valid, draft: edit }, base, false)).toBeUndefined();
  expect(publishBlocked({ baseMissing: false, validation: valid, draft: edit }, base, true)).toContain('problems');
  expect(publishBlocked({ baseMissing: false, validation: { state: 'running', diagnostics: [] }, draft: edit }, base, false)).toBe('Checking the draft…');
  expect(publishBlocked({ baseMissing: false, validation: valid, draft: edit }, undefined, false)).toContain('Loading');
  expect(publishBlocked({ baseMissing: true, validation: valid, draft: edit }, base, false)).toContain('no longer exists');
  expect(publishBlocked({ baseMissing: false, baseFailed: true, validation: valid, draft: edit }, undefined, false)).toContain("couldn't be loaded");
});
