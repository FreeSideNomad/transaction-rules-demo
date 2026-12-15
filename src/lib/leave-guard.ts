// Holds hash-route navigation while something on screen has unsaved edits.

export const leaveMessage = 'You have unsaved edits. Leave and discard them?';

export interface LeaveGuardHost {
  hash(): string;
  state(): unknown;
  replaceState(state: unknown): void;
  go(delta: number): void;
  confirm(message: string): boolean;
}

const key = 'leaveGuardPosition';

export function createLeaveGuard(host: LeaveGuardHost) {
  const holders = new Set<symbol>();
  const positionOf = () => {
    const value = (host.state() as Record<string, unknown> | null)?.[key];
    return typeof value === 'number' ? value : undefined;
  };
  // Only the state is replaced: rewriting an entry's URL would corrupt the history.
  const stamp = (position: number) => host.replaceState({ ...host.state() as object | null, [key]: position });
  // A reload keeps the entry's state, and with it the position.
  let position = positionOf() ?? 0;
  stamp(position);
  let shown = host.hash();

  return {
    hold() {
      const holder = Symbol();
      holders.add(holder);
      return () => { holders.delete(holder); };
    },
    dirty: () => holders.size > 0,
    /** Call on every hashchange: says whether to show the new route. The URL has already changed by then. */
    allow() {
      const hash = host.hash();
      // The step back after a declined question landing where we already are.
      if (hash === shown) return false;
      const stamped = positionOf();
      // An entry without a stamp is a new one, directly after the one shown.
      const next = stamped ?? position + 1;
      if (stamped === undefined) stamp(next);
      if (holders.size && !host.confirm(leaveMessage)) {
        host.go(position - next);
        return false;
      }
      position = next;
      shown = hash;
      return true;
    },
  };
}
