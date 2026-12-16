// The new Studio is unfinished, so the live site keeps the old one until Task 23 switches over.
// This is the only place that reads the switch. `?studio=next` turns it on, `?studio=old` off.
const KEY = 'studio.next';

export function studioNext(): boolean {
  try { return localStorage.getItem(KEY) === '1'; } catch { return false; }
}

/** The router calls this on every hash change with the hash route's query. */
export function syncStudioFlag(query: URLSearchParams): void {
  const value = query.get('studio');
  try {
    if (value === 'next') localStorage.setItem(KEY, '1');
    else if (value === 'old') localStorage.removeItem(KEY);
  } catch { /* storage unavailable (private mode): the switch stays off */ }
}
