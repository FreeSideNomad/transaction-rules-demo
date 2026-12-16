// Holds hash-route navigation while something on screen has unsaved edits.

export const leaveMessage = 'You have unsaved edits. Leave and discard them?';

export interface LeaveGuardHost {
  hash(): string;
  state(): unknown;
  replaceState(state: unknown): void;
  /** Puts `hash` in the current entry's URL, keeping its state, without a hashchange. */
  restore(hash: string): void;
  go(delta: number): void;
  confirm(message: string): boolean;
  /** Runs `callback` once the history has had time to settle; returns a cancel. */
  later(callback: () => void): () => void;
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
  // The position of the entry the browser stands on, as far as the guard has seen.
  let here = position;
  // Set while a step back is on its way: the position of the entry last seen during it.
  let reverting: number | undefined;
  // Cancels the step back that waits for the history to settle.
  let waiting: (() => void) | undefined;
  const stopWaiting = () => { waiting?.(); waiting = undefined; };
  // Set while the question is open. Firefox keeps delivering hashchanges then, so allow() can
  // run again inside confirm(); such a move is part of the same attempt to leave.
  let asking = false;
  // Set by replacing(): the next new entry replaces the current one instead of following it.
  let replaced = false;

  return {
    hold() {
      const holder = Symbol();
      holders.add(holder);
      return () => { holders.delete(holder); };
    },
    dirty: () => holders.size > 0,
    /** Call just before location.replace(): the entry it makes takes the current one's place. */
    replacing() { replaced = true; },
    /**
     * Call on every popstate. Every move raises one, also a move whose hashchange the app passes
     * over, and a jump between two entries with the same hash, which raises no hashchange.
     */
    popped() {
      // A new entry comes directly after the one the browser last stood on, or replaces it.
      if (positionOf() === undefined) stamp(replaced ? here : here + 1);
      replaced = false;
      here = positionOf()!;
      if (reverting === undefined) {
        if (host.hash() === shown) position = here;
      } else if (here === position && host.hash() === shown) {
        // The step back has landed, though its hashchange may come too late to say so.
        reverting = undefined;
        stopWaiting();
      }
    },
    /** Call on every hashchange: says whether to show the new route. The URL has already changed by then. */
    allow() {
      // The question that is open answers for this move too; its answer acts on where it stands.
      if (asking) return false;
      const stamped = positionOf();
      if (stamped !== undefined) here = stamped;
      // With nothing left to protect, wherever the browser is now is where the user goes.
      if (!holders.size) { reverting = undefined; stopWaiting(); }
      if (reverting !== undefined) {
        // Only the position says the step back has landed: other entries can have the same hash.
        if (stamped === position) {
          reverting = undefined;
          stopWaiting();
          if (host.hash() === shown) return false;
          // A link from an entry short of the shown one dropped the entries ahead and took its
          // place: it is a new attempt to leave, asked about below.
        } else {
          // The user moved again first, or a move queued before the step back landed ahead of it.
          // A browser applies go() relative to wherever it stands when the move's turn comes, so a
          // step aimed now would add to the one still on its way and overshoot. Aim once more from
          // wherever the history stands when it has settled, without asking twice.
          reverting = here = stamped ?? reverting + 1;
          if (stamped === undefined) stamp(reverting);
          stopWaiting();
          waiting = host.later(() => {
            waiting = undefined;
            // Nothing is held any more: wherever the browser is now is where the user goes.
            if (!holders.size) reverting = undefined;
            if (reverting === undefined) return;
            const at = positionOf() ?? reverting;
            // Landed already, though its hashchange was passed over for a later one. An entry
            // that took the shown one's place is left to its hashchange, which asks.
            if (at !== position) host.go(position - at);
            else if (host.hash() === shown) reverting = undefined;
          });
          return false;
        }
      }
      const hash = host.hash();
      if (hash === shown) return false;
      // An entry without a stamp is a new one, directly after the one shown.
      const next = here = stamped ?? position + 1;
      if (stamped === undefined) stamp(next);
      if (holders.size) {
        asking = true;
        let leave: boolean;
        try { leave = host.confirm(leaveMessage); } finally { asking = false; }
        // Another move can land while the question is open: act on where the history stands now.
        const at = positionOf() ?? next;
        if (!leave) {
          if (at !== position) {
            reverting = at;
            host.go(position - at);
          } else if (host.hash() !== shown) {
            // The shown entry itself was replaced: there is nothing to step back to.
            host.restore(shown);
          }
          return false;
        }
        if (host.hash() === shown && at === position) return false;
        position = at;
        shown = host.hash();
        return true;
      }
      position = next;
      shown = hash;
      return true;
    },
  };
}
