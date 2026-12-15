import { useCallback, useEffect, useRef } from 'react';
import { createLeaveGuard } from '../lib/leave-guard';

// Created on import, so the first history entry is stamped before any navigation.
export const leaveGuard = createLeaveGuard({
  hash: () => window.location.hash,
  state: () => window.history.state,
  replaceState: state => window.history.replaceState(state, ''),
  go: delta => window.history.go(delta),
  confirm: message => window.confirm(message),
});

/** While `dirty`, leaving the page asks first. Call the result just before navigating away from saved work. */
export function useUnsavedGuard(dirty: boolean): () => void {
  const release = useRef<() => void>(() => undefined);
  useEffect(() => {
    if (!dirty) return;
    const drop = leaveGuard.hold();
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    release.current = () => { drop(); window.removeEventListener('beforeunload', warn); };
    return () => release.current();
  }, [dirty]);
  return useCallback(() => release.current(), []);
}
