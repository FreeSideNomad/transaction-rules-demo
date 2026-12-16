import { useEffect, useMemo, useState } from 'react';
import type { AccountApi, CalendarRevision } from '../../../account-api';

// A published calendar revision never changes, so each id is fetched once per page load.
const cache = new Map<string, CalendarRevision>();

/** The calendar revisions with these ids, as they arrive. Revisions that can't be fetched stay absent. */
export function useCalendarRevisions(api: AccountApi, ids: string[]): Record<string, CalendarRevision> {
  const key = ids.join('\n');
  const [loaded, setLoaded] = useState(0);
  useEffect(() => {
    let active = true;
    for (const id of key ? key.split('\n') : []) {
      if (cache.has(id)) continue;
      api.getCalendar(id).then(found => {
        cache.set(id, found);
        if (active) setLoaded(n => n + 1);
      }, () => undefined);
    }
    return () => { active = false; };
  }, [api, key]);
  // `loaded` is the signal that the cache has grown.
  return useMemo(() => Object.fromEntries((key ? key.split('\n') : []).flatMap(id => cache.has(id) ? [[id, cache.get(id)!]] : [])), [key, loaded]);
}
