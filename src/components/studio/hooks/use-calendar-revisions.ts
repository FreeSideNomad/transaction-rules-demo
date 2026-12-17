import { useCallback, useEffect, useMemo, useState } from 'react';
import type { AccountApi, CalendarRevision } from '../../../account-api';
import { onTestReset } from '../../../lib/test-reset';

// A published calendar revision never changes, so each id is fetched once per page load.
// In-flight requests are shared, so mounts that ask together fetch once.
const cache = new Map<string, CalendarRevision>();
const inflight = new Map<string, Promise<CalendarRevision>>();
// A request still out when tests reset the cache must not fill it afterwards (the app never resets).
let generation = 0;
onTestReset(() => { cache.clear(); inflight.clear(); generation += 1; });

function fetchOnce(api: AccountApi, id: string): Promise<CalendarRevision> {
  let request = inflight.get(id);
  if (!request) {
    const started = generation;
    const pending: Promise<CalendarRevision> = api.getCalendar(id)
      .then(found => { if (started === generation) cache.set(id, found); return found; })
      .finally(() => { if (inflight.get(id) === pending) inflight.delete(id); });
    request = pending;
    inflight.set(id, request);
  }
  return request;
}

export interface CalendarRevisions { revisions: Record<string, CalendarRevision>; failed: string[]; retry: () => void }

/** The calendar revisions with these ids, as they arrive; ids that could not be fetched are in `failed` until `retry`. */
export function useCalendarRevisions(api: AccountApi, ids: string[]): CalendarRevisions {
  const key = ids.join('\n');
  const [loaded, setLoaded] = useState(0);
  const [failures, setFailures] = useState<string[]>([]);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    let missed = false;
    for (const id of key ? key.split('\n') : []) {
      if (cache.has(id)) { missed ||= !(id in revisions); continue; }
      fetchOnce(api, id).then(
        () => { if (active) { setFailures(previous => previous.filter(failed => failed !== id)); setLoaded(n => n + 1); } },
        () => { if (active) setFailures(previous => previous.includes(id) ? previous : [...previous, id]); },
      );
    }
    // Another mount's request can land between this render and this effect: render again to show what it cached.
    if (missed) setLoaded(n => n + 1);
    return () => { active = false; };
  }, [api, key, attempt]);
  const retry = useCallback(() => { setFailures([]); setAttempt(n => n + 1); }, []);
  // `loaded` is the signal that the cache has grown.
  const revisions = useMemo(() => Object.fromEntries((key ? key.split('\n') : []).flatMap(id => cache.has(id) ? [[id, cache.get(id)!]] : [])), [key, loaded]);
  const failed = useMemo(() => failures.filter(id => key.split('\n').includes(id)), [failures, key]);
  return { revisions, failed, retry };
}
