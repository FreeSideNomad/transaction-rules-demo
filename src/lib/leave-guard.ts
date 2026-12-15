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
  // Set while a step back is on its way: the position of the entry it was last aimed from.
  let reverting: number | undefined;

  return {
    hold() {
      const holder = Symbol();
      holders.add(holder);
      return () => { holders.delete(holder); };
    },
    dirty: () => holders.size > 0,
    /**
     * Call on every popstate. A jump between two entries with the same hash raises no hashchange,
     * yet it moves to another position.
     */
    popped() {
      if (reverting === undefined && host.hash() === shown) position = positionOf() ?? position;
    },
    /** Call on every hashchange: says whether to show the new route. The URL has already changed by then. */
    allow() {
      const stamped = positionOf();
      // With nothing left to protect, wherever the browser is now is where the user goes.
      if (!holders.size) reverting = undefined;
      if (reverting !== undefined) {
        // Only the position says the step back has landed: other entries can have the same hash.
        if (stamped === position) {
          reverting = undefined;
          return false;
        }
        // The user moved again first. Aim once more from there, without asking twice.
        const from = stamped ?? reverting + 1;
        if (stamped === undefined) stamp(from);
        if (from !== reverting) {
          reverting = from;
          host.go(position - from);
        }
        return false;
      }
      const hash = host.hash();
      if (hash === shown) return false;
      // An entry without a stamp is a new one, directly after the one shown.
      const next = stamped ?? position + 1;
      if (stamped === undefined) stamp(next);
      if (holders.size && !host.confirm(leaveMessage)) {
        reverting = next;
        host.go(position - next);
        return false;
      }
      position = next;
      shown = hash;
      return true;
    },
  };
}
