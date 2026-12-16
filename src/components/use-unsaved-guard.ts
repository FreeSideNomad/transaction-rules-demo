import { useCallback, useEffect, useRef } from 'react';
import { createLeaveGuard } from '../lib/leave-guard';

const settleMs = 200;

// Created on import, so the first history entry is stamped before any navigation.
export const leaveGuard = createLeaveGuard({
  hash: () => window.location.hash,
  state: () => window.history.state,
  replaceState: state => window.history.replaceState(state, ''),
  restore: hash => window.history.replaceState(window.history.state, '', hash),
  go: delta => window.history.go(delta),
  confirm: message => window.confirm(message),
  // Queued traversals land within a few frames of each other; this outlasts them on a busy machine.
  later: callback => {
    const timer = window.setTimeout(callback, settleMs);
    return () => window.clearTimeout(timer);
  },
});

/** While `dirty`, leaving the page asks first. Call the result just before navigating away from saved work. */
export function useUnsavedGuard(dirty: boolean): () => void {
  const release = useRef<() => void>(() => undefined);
  useEffect(() => {
    if (!dirty) return;
    const drop = leaveGuard.hold();
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
    // A page restored from the back-forward cache reloads itself (worker-fetch), so it must not warn
    // then. It is never shown again without that reload, so there is nothing to add back.
    const stow = (event: PageTransitionEvent) => { if (event.persisted) window.removeEventListener('beforeunload', warn); };
    window.addEventListener('beforeunload', warn);
    window.addEventListener('pagehide', stow);
    release.current = () => {
      drop();
      window.removeEventListener('beforeunload', warn);
      window.removeEventListener('pagehide', stow);
    };
    return () => release.current();
  }, [dirty]);
  return useCallback(() => release.current(), []);
}
