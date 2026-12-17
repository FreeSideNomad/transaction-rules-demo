import { expect, test } from 'bun:test';
import { createDraftSession } from './draft-session';

test('a draft is locked from begin to end, and only that draft', () => {
  const session = createDraftSession();
  expect(session.isPublishing('a')).toBe(false);
  session.begin('a');
  expect(session.isPublishing('a')).toBe(true);
  expect(session.isPublishing('b')).toBe(false);
  session.end('a');
  expect(session.isPublishing('a')).toBe(false);
});
test('listeners hear every change and can stop listening', () => {
  const session = createDraftSession();
  let heard = 0;
  const stop = session.subscribe(() => { heard += 1; });
  session.begin('a'); session.end('a');
  expect(heard).toBe(2);
  stop();
  session.begin('a');
  expect(heard).toBe(2);
});
test('a second begin on a locked draft is refused', () => {
  const session = createDraftSession();
  expect(session.begin('a')).toBe(true);
  expect(session.begin('a')).toBe(false);
});
test('a workspace counts as mounted until every mount has gone', () => {
  const session = createDraftSession();
  const first = session.mount('a'), second = session.mount('a');
  expect(session.isMounted('a')).toBe(true);
  first();
  expect(session.isMounted('a')).toBe(true);
  second();
  expect(session.isMounted('a')).toBe(false);
});
test('unfinished entries are counted per workspace on a draft', () => {
  const session = createDraftSession();
  const first = session.markUnfinished('a'), second = session.markUnfinished('a');
  expect(session.hasUnfinished('a')).toBe(true);
  expect(session.hasUnfinished('b')).toBe(false);
  first();
  expect(session.hasUnfinished('a')).toBe(true);
  second();
  expect(session.hasUnfinished('a')).toBe(false);
});
