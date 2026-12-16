import { describe, expect, test } from 'bun:test';
import { createLeaveGuard, leaveMessage } from './leave-guard';

// A tab's session history. go() only moves; the test delivers the hashchange by calling allow().
function tab(first = '#/a') {
  const entries: { hash: string; state: unknown }[] = [{ hash: first, state: null }];
  const asked: string[] = [];
  const moves: number[] = [];
  const queued: number[] = [];
  const timers = new Set<() => void>();
  let index = 0;
  const host = {
    answer: false,
    // A browser applies go() later. With `deferred`, a move waits for land().
    deferred: false,
    hash: () => entries[index].hash,
    state: () => entries[index].state,
    replaceState: (state: unknown) => { entries[index].state = state; },
    restore: (hash: string) => { entries[index].hash = hash; },
    go: (delta: number) => { moves.push(delta); if (host.deferred) queued.push(delta); else index += delta; },
    confirm: (message: string) => { asked.push(message); host.onConfirm?.(); return host.answer; },
    onConfirm: undefined as (() => void) | undefined,
    later: (callback: () => void) => { timers.add(callback); return () => { timers.delete(callback); }; },
  };
  return {
    host, asked, moves, entries,
    push: (hash: string) => { entries.splice(++index, entries.length, { hash, state: null }); },
    at: () => host.hash(),
    // The user's own traversal, which applies at once.
    traverse: (delta: number) => { index += delta; },
    land: () => { index += queued.shift()!; },
    // The history has settled: whatever waited for that runs.
    settle: () => { const due = [...timers]; timers.clear(); due.forEach(callback => callback()); },
    waiting: () => timers.size,
    // A browser's traversal queue, where the user's moves and go() wait their turn alike. A move
    // applies relative to wherever the history stands when its turn comes, and one that would
    // leave the history does nothing.
    queue: (delta: number) => { queued.push(delta); },
    queued: () => queued.length,
    next: () => {
      const delta = queued.shift()!;
      const before = index;
      if (index + delta >= 0 && index + delta < entries.length) index += delta;
      return entries[before].hash !== entries[index].hash;
    },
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

  test('a second allow() before go lands neither asks nor steps again', () => {
    const { page, guard } = visited();
    guard.hold();
    page.host.deferred = true;
    page.push('#/d');
    expect(guard.allow()).toBe(false);
    expect(guard.allow()).toBe(false);
    expect(page.asked.length).toBe(1);
    expect(page.moves).toEqual([-1]);
    page.land();
    expect(guard.allow()).toBe(false);
    expect(page.at()).toBe('#/c');
    expect(page.asked.length).toBe(1);
  });

  test('another navigation before the revert lands is re-aimed once the history settles, without asking', () => {
    const { page, guard } = visited();
    guard.hold();
    page.host.deferred = true;
    page.traverse(-1);
    expect(guard.allow()).toBe(false);
    page.traverse(-1);
    expect(guard.allow()).toBe(false);
    expect(page.asked.length).toBe(1);
    // Nothing more is aimed while the first step back may still be on its way.
    expect(page.moves).toEqual([1]);
    page.land();
    expect(guard.allow()).toBe(false);
    page.settle();
    expect(page.moves).toEqual([1, 1]);
    page.land();
    expect(guard.allow()).toBe(false);
    expect(page.at()).toBe('#/c');
    expect(page.waiting()).toBe(0);
    // Standing on the shown entry again, the guard asks about the next navigation.
    page.traverse(-1);
    expect(guard.allow()).toBe(false);
    expect(page.asked.length).toBe(2);
  });

  // Plays the browser: each queued move in turn, with its hashchange; then, once the queue is
  // empty, whatever waited for the history to settle, until nothing is left.
  function play(page: ReturnType<typeof tab>, guard: ReturnType<typeof createLeaveGuard>) {
    for (let turns = 0; turns < 50; turns++) {
      if (page.queued()) { if (page.next()) guard.allow(); }
      else if (page.waiting()) page.settle();
      else return;
    }
    throw new Error('the history never settled');
  }

  test('two Backs at once, with entries ahead, ask once and end on the shown entry', () => {
    const page = tab();
    const guard = createLeaveGuard(page.host);
    for (const hash of ['#/b', '#/c', '#/d', '#/e']) { page.push(hash); guard.allow(); }
    page.traverse(-2);
    guard.allow();
    expect(page.at()).toBe('#/c');
    guard.hold();
    page.host.deferred = true;
    page.queue(-1);
    page.queue(-1);
    play(page, guard);
    expect(page.asked).toEqual([leaveMessage]);
    expect(page.at()).toBe('#/c');
    expect(page.queued()).toBe(0);
    // The next navigation is asked about again.
    page.traverse(1);
    expect(guard.allow()).toBe(false);
    expect(page.asked.length).toBe(2);
  });

  // Firefox delivers the next hashchange while confirm() is open, so allow() runs inside it.
  function backTwiceWhileAsking(answer: boolean) {
    const page = tab();
    const guard = createLeaveGuard(page.host);
    for (const hash of ['#/b', '#/c', '#/d']) { page.push(hash); guard.allow(); }
    page.traverse(-1);
    guard.allow();
    guard.hold();
    page.host.answer = answer;
    page.host.deferred = true;
    page.queue(-1);
    page.queue(-1);
    page.host.onConfirm = () => {
      page.host.onConfirm = undefined;
      page.next();
      expect(guard.allow()).toBe(false);
    };
    page.next();
    const shown = guard.allow();
    play(page, guard);
    return { page, guard, shown };
  }

  test('a Back that lands while the question is open is part of it: declined steps back once from there', () => {
    const { page, shown } = backTwiceWhileAsking(false);
    expect(shown).toBe(false);
    expect(page.asked).toEqual([leaveMessage]);
    expect(page.moves).toEqual([2]);
    expect(page.at()).toBe('#/c');
  });

  test('a Back that lands while the question is open is part of it: accepted shows where it stands', () => {
    const { page, guard, shown } = backTwiceWhileAsking(true);
    expect(shown).toBe(true);
    expect(page.asked).toEqual([leaveMessage]);
    expect(page.moves).toEqual([]);
    expect(page.at()).toBe('#/a');
    // The next move is measured from #/a: Forward one step is #/b, and is asked about.
    page.host.answer = false;
    page.host.deferred = false;
    page.traverse(1);
    expect(guard.allow()).toBe(false);
    expect(page.moves).toEqual([-1]);
    expect(page.at()).toBe('#/a');
  });

  test('a new link before the revert lands is stepped back over without asking', () => {
    const { page, guard } = visited();
    guard.hold();
    page.host.deferred = true;
    page.traverse(-1);
    expect(guard.allow()).toBe(false);
    page.push('#/d');
    expect(guard.allow()).toBe(false);
    expect(page.asked.length).toBe(1);
    expect(page.entries[2].state).toEqual({ leaveGuardPosition: 2 });
  });

  test('the revert has landed when the position matches, not the hash', () => {
    const page = tab();
    const guard = createLeaveGuard(page.host);
    for (const hash of ['#/b', '#/a']) { page.push(hash); guard.allow(); }
    guard.hold();
    page.host.deferred = true;
    page.traverse(-1);
    expect(guard.allow()).toBe(false);
    // Another entry with the shown hash, two steps before the shown one.
    page.traverse(-1);
    guard.popped();
    expect(guard.allow()).toBe(false);
    page.land();
    page.settle();
    expect(page.moves).toEqual([1, 1]);
    expect(page.asked.length).toBe(1);
  });

  test('a step back whose hashchange is passed over has landed by its popstate, so the next link asks', () => {
    const { page, guard } = visited();
    guard.hold();
    page.host.deferred = true;
    page.push('#/d');
    expect(guard.allow()).toBe(false);
    page.land();
    guard.popped();
    // A link before the landing's hashchange: the app passes that hashchange over as stale.
    page.push('#/e');
    expect(guard.allow()).toBe(false);
    expect(page.asked.length).toBe(2);
    expect(page.waiting()).toBe(0);
  });

  test('entries whose hashchange is passed over are stamped by their popstate, so a step back finds the shown entry', () => {
    const { page, guard } = visited();
    // A link, then straight away the shown route again: the app passes the first hashchange over,
    // and the second shows what is already shown.
    page.push('#/d');
    guard.popped();
    page.push('#/c');
    guard.popped();
    expect(guard.allow()).toBe(false);
    guard.hold();
    page.host.deferred = true;
    page.push('#/e');
    guard.popped();
    expect(guard.allow()).toBe(false);
    page.land();
    guard.popped();
    expect(guard.allow()).toBe(false);
    expect(page.at()).toBe('#/c');
    expect(page.waiting()).toBe(0);
    // Standing on the shown entry, the next link is asked about.
    page.push('#/f');
    guard.popped();
    expect(guard.allow()).toBe(false);
    expect(page.asked.length).toBe(2);
    expect(page.entries.map(entry => (entry.state as { leaveGuardPosition: number }).leaveGuardPosition)).toEqual([0, 1, 2, 3, 4, 5]);
  });

  test('a link that takes the shown entry\'s place during a step back is asked about, and declined puts the shown URL back', () => {
    const page = tab();
    const guard = createLeaveGuard(page.host);
    for (const hash of ['#/b', '#/c', '#/d']) { page.push(hash); guard.allow(); }
    page.traverse(-1);
    guard.allow();
    guard.hold();
    page.host.deferred = true;
    page.traverse(-1);
    expect(guard.allow()).toBe(false);
    page.traverse(-1);
    expect(guard.allow()).toBe(false);
    page.land();
    expect(guard.allow()).toBe(false);
    // One entry short of #/c, a link drops the entries ahead and takes #/c's position.
    page.push('#/x');
    guard.popped();
    expect(guard.allow()).toBe(false);
    expect(page.asked.length).toBe(2);
    expect(page.at()).toBe('#/c');
    page.settle();
    expect(page.moves).toEqual([1]);
    // Accepted, the next link leaves.
    page.host.answer = true;
    page.push('#/y');
    guard.popped();
    expect(guard.allow()).toBe(true);
  });

  test('a replaced entry keeps the position of the one it replaces, so a declined Back steps forward again', () => {
    const { page, guard } = visited();
    // The app swaps #/c for #/c2 with location.replace: same place in the history, no state.
    guard.replacing();
    page.entries[2] = { hash: '#/c2', state: null };
    guard.popped();
    expect(guard.allow()).toBe(true);
    expect(page.entries[2].state).toEqual({ leaveGuardPosition: 2 });
    guard.hold();
    page.traverse(-1);
    guard.popped();
    expect(guard.allow()).toBe(false);
    expect(page.moves).toEqual([1]);
    expect(page.at()).toBe('#/c2');
  });

  test('a step back waiting for the history to settle still lands once nothing is held, so the URL matches the screen', () => {
    const { page, guard } = visited();
    const release = guard.hold();
    page.host.deferred = true;
    page.traverse(-1);
    expect(guard.allow()).toBe(false);
    page.traverse(-1);
    expect(guard.allow()).toBe(false);
    page.land();
    release();
    page.settle();
    expect(page.moves).toEqual([1, 1]);
    page.land();
    expect(guard.allow()).toBe(false);
    expect(page.at()).toBe('#/c');
  });

  test('releasing while a revert is pending drops it and shows the navigation', () => {
    const { page, guard } = visited();
    const release = guard.hold();
    page.host.deferred = true;
    page.push('#/d');
    expect(guard.allow()).toBe(false);
    release();
    page.push('#/e');
    expect(guard.allow()).toBe(true);
    // Nothing stale is left over for the next holder.
    guard.hold();
    page.push('#/f');
    expect(guard.allow()).toBe(false);
    expect(page.asked.length).toBe(2);
  });

  test('a jump between entries with the same hash is followed, so the next step back is right', () => {
    const page = tab();
    const guard = createLeaveGuard(page.host);
    for (const hash of ['#/b', '#/a']) { page.push(hash); guard.allow(); }
    // No hashchange here, only popstate.
    page.traverse(-2);
    guard.popped();
    guard.hold();
    page.traverse(1);
    expect(guard.allow()).toBe(false);
    expect(page.moves).toEqual([-1]);
    expect(page.at()).toBe('#/a');
  });
});
