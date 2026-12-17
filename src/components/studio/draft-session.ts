import { useSyncExternalStore } from 'react';
import { onTestReset } from '../../lib/test-reset';

/**
 * What every workspace on a draft must agree on while the app is open, in memory only: a reload ends a publish request,
 * so nothing here is stored. A draft being published is locked, so no workspace can change what the request carries,
 * and the publish that finishes knows whether a workspace is still on the draft.
 */
export function createDraftSession() {
  const publishing = new Set<string>();
  const unfinished = new Map<string, number>();
  const mounted = new Map<string, number>();
  const listeners = new Set<() => void>();
  const changed = () => listeners.forEach(listener => listener());
  // A publish a test left waiting must not lock the next test's draft.
  onTestReset(() => { publishing.clear(); mounted.clear(); });
  return {
    /** Locks the draft; false when it is locked already. */
    begin(id: string): boolean { if (publishing.has(id)) return false; publishing.add(id); changed(); return true; },
    end(id: string) { if (publishing.delete(id)) changed(); },
    isPublishing: (id: string) => publishing.has(id),
    /** A workspace on the draft is showing; call the result when it goes. */
    mount(id: string): () => void {
      mounted.set(id, (mounted.get(id) ?? 0) + 1);
      return () => { const left = (mounted.get(id) ?? 1) - 1; if (left > 0) mounted.set(id, left); else mounted.delete(id); };
    },
    isMounted: (id: string) => mounted.has(id),
    /** A workspace on the draft holds entries it could not save yet (a rate typed but not a number): the saved draft
     *  looks valid, yet Publish waits. A guided tour's checkpoint reads this beside the saved draft. */
    markUnfinished(id: string): () => void {
      unfinished.set(id, (unfinished.get(id) ?? 0) + 1);
      return () => { const left = (unfinished.get(id) ?? 1) - 1; if (left > 0) unfinished.set(id, left); else unfinished.delete(id); };
    },
    hasUnfinished: (id: string) => unfinished.has(id),
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
  };
}

export const draftSession = createDraftSession();

/** True while a publish of the draft is running, wherever it was started. */
export function usePublishing(id: string): boolean {
  return useSyncExternalStore(draftSession.subscribe, () => draftSession.isPublishing(id));
}
