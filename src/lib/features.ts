// Feature toggles. Each feature has a default here; a browser can override it.
//
// Account overview charts are off by default (2026-12-17). To turn them on in one browser, open
// the app with `charts=1` in the query, before or inside the hash route:
//   https://…/transaction-rules-demo/?charts=1#/accounts/detail/fixed-mortgage
//   https://…/transaction-rules-demo/#/accounts/detail/fixed-mortgage?charts=1
// The choice is saved in localStorage under `feature.charts`, so in-app navigation (which drops
// the query) keeps it; `charts=0` turns them off again. The query before the hash wins over the
// one inside it. Off, the overview neither draws nor requests a chart, and the Studio hides its
// chart-line editor; the engine endpoint, OpenAPI and stored chart configuration are unchanged.

export const featureDefaults = { charts: false };

const chartsKey = 'feature.charts';

type Place = Pick<Location, 'search' | 'hash'>;
type Store = Pick<Storage, 'getItem' | 'setItem'>;

/** The value of `charts` in the URL's query, or in the query of its hash route. */
function requested(place: Place): string | null {
  const search = new URLSearchParams(place.search).get('charts');
  if (search !== null) return search;
  const query = place.hash.indexOf('?');
  return query < 0 ? null : new URLSearchParams(place.hash.slice(query + 1)).get('charts');
}

/** Whether the account overview charts are on: the URL's `charts=1`/`charts=0`, saved for later
 * pages, else the saved choice, else the default. */
export function chartsEnabled(
  place: Place | undefined = globalThis.location,
  store: Store | undefined = globalThis.localStorage,
): boolean {
  const asked = place ? requested(place) : null;
  if (asked === '1' || asked === '0') {
    try { store?.setItem(chartsKey, asked); } catch { /* storage refused: the URL still decides */ }
    return asked === '1';
  }
  try {
    const saved = store?.getItem(chartsKey);
    if (saved === '1' || saved === '0') return saved === '1';
  } catch { /* storage refused: use the default */ }
  return featureDefaults.charts;
}
