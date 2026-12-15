import { describe, expect, test } from 'bun:test';
import { createLeaveGuard, leaveMessage } from './leave-guard';

// A tab's session history. go() only moves; the test delivers the hashchange by calling allow().
function tab(first = '#/a') {
  const entries: { hash: string; state: unknown }[] = [{ hash: first, state: null }];
  const asked: string[] = [];
  const moves: number[] = [];
  let index = 0;
  const host = {
    answer: false,
    hash: () => entries[index].hash,
    state: () => entries[index].state,
    replaceState: (state: unknown) => { entries[index].state = state; },
    go: (delta: number) => { moves.push(delta); index += delta; },
    confirm: (message: string) => { asked.push(message); return host.answer; },
  };
  return {
    host, asked, moves, entries,
    push: (hash: string) => { entries.splice(++index, entries.length, { hash, state: null }); },
    at: () => host.hash(),
  };
}

// #/a, #/b, #/c visited in that order, standing on #/c.
function visited() {
  const page = tab();
  const guard = createLeaveGuard(page.host);
  for (const hash of ['#/b', '#/c']) { page.push(hash); expect(guard.allow()).toBe(true); }
  return { page, guard };
}

describe('leave guard', () => {
  test('nothing held: every navigation is allowed without asking', () => {
    const { page, guard } = visited();
    page.host.go(-2);
    expect(guard.allow()).toBe(true);
    expect(guard.dirty()).toBe(false);
    expect(page.asked).toEqual([]);
  });

  test('a new link declined is stepped back over, and the landing does not ask again', () => {
    const { page, guard } = visited();
    guard.hold();
    expect(guard.dirty()).toBe(true);
    page.push('#/d');
    expect(guard.allow()).toBe(false);
    expect(page.asked).toEqual([leaveMessage]);
    expect(page.asked).toEqual(['You have unsaved edits. Leave and discard them?']);
    expect(page.moves).toEqual([-1]);
    expect(page.at()).toBe('#/c');
    expect(guard.allow()).toBe(false);
    expect(page.asked.length).toBe(1);
  });

  test('a new link accepted is shown', () => {
    const { page, guard } = visited();
    guard.hold();
    page.host.answer = true;
    page.push('#/d');
    expect(guard.allow()).toBe(true);
    expect(page.moves).toEqual([]);
  });

  test('Back declined goes forward again; accepted stays back', () => {
    const { page, guard } = visited();
    guard.hold();
    page.host.go(-1);
    expect(guard.allow()).toBe(false);
    expect(page.moves).toEqual([-1, 1]);
    expect(page.at()).toBe('#/c');
    expect(guard.allow()).toBe(false);
    page.host.answer = true;
    page.host.go(-1);
    expect(guard.allow()).toBe(true);
    expect(page.at()).toBe('#/b');
    expect(page.asked.length).toBe(2);
  });

  test('Back over several entries is undone by the same number of steps', () => {
    const { page, guard } = visited();
    guard.hold();
    page.host.go(-2);
    expect(guard.allow()).toBe(false);
    expect(page.moves).toEqual([-2, 2]);
  });

  test('Forward declined goes back', () => {
    const { page, guard } = visited();
    page.host.go(-1);
    expect(guard.allow()).toBe(true);
    guard.hold();
    page.host.go(1);
    expect(guard.allow()).toBe(false);
    expect(page.moves).toEqual([-1, 1, -1]);
    expect(page.at()).toBe('#/b');
  });

  test('a released holder does not ask, and releasing twice leaves other holders', () => {
    const { page, guard } = visited();
    const first = guard.hold();
    const second = guard.hold();
    first();
    first();
    expect(guard.dirty()).toBe(true);
    second();
    expect(guard.dirty()).toBe(false);
    page.push('#/d');
    expect(guard.allow()).toBe(true);
    expect(page.asked).toEqual([]);
  });

  test('entries are stamped with their position, keeping other state, and no URL changes', () => {
    const page = tab();
    page.entries[0].state = { other: 1 };
    const guard = createLeaveGuard(page.host);
    expect(page.entries[0].state).toEqual({ other: 1, leaveGuardPosition: 0 });
    page.push('#/b');
    guard.allow();
    expect(page.entries[1].state).toEqual({ leaveGuardPosition: 1 });
    expect(page.entries.map(entry => entry.hash)).toEqual(['#/a', '#/b']);
  });

  test('a reload keeps the stamp, so Back and Forward still compute their step', () => {
    const { page } = visited();
    const reloaded = createLeaveGuard(page.host);
    expect(page.entries[2].state).toEqual({ leaveGuardPosition: 2 });
    reloaded.hold();
    page.host.go(-1);
    expect(reloaded.allow()).toBe(false);
    expect(page.moves).toEqual([-1, 1]);
  });
});
