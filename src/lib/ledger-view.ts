import type { AccountPosting, AccountView } from '../account-api';
import { normalizeDecimal } from './account-money';
import { withTriggeringParents } from './posting-tree';
import { isAccrual, originOf, type Display, type Origin } from './presentation';

/**
 * The rows and traced positions an account's ledger shows. The account page and the Studio's preview share it, so the
 * preview shows what the real ledger will. Filtering only hides rows: each keeps the running totals it was posted with,
 * and a change of a traced position is judged against the posting before it, shown or not. Accruals follow their own
 * toggle, except that a trace always has the ones that move its positions.
 */
export function ledgerView(
  postings: AccountPosting[], positions: AccountView['positions'], display: Display,
  choice: { trace?: string[]; origins?: Origin[]; showAccruals?: boolean } = {},
) {
  const availableTraces = positions.filter(position => postings.some(row => row.positions?.[position.name] !== undefined));
  const running = display.ledger.columns.flatMap(column => column.startsWith('running:') ? [column.slice('running:'.length)] : []);
  const selected = choice.trace ?? (running.length ? running : availableTraces.slice(0, 1).map(position => position.name));
  const traces = availableTraces.filter(position => selected.includes(position.name));
  const origins = choice.origins ?? display.ledger.default_filters.origins;
  const showAccruals = choice.showAccruals ?? display.ledger.default_filters.show_accruals;
  const rows = withTriggeringParents(postings, (row, index) => {
    if (!origins.includes(originOf(row))) return false;
    const movesTrace = traces.some(({ name }) =>
      normalizeDecimal(row.positions?.[name] ?? '0') !== normalizeDecimal(postings[index - 1]?.positions?.[name] ?? '0'));
    if (isAccrual(display, row.type)) return showAccruals || movesTrace;
    return !traces.length || movesTrace;
  }, row => origins.includes(originOf(row)));
  return { rows, traces, availableTraces, origins, showAccruals };
}
