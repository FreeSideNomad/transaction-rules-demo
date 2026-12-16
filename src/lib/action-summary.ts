// One-line descriptions of what an action will do, from its current inputs. Callers pass labels and
// amounts already formatted for display.

const dayNumber = (date: string) => {
  const [year, month, day] = date.split('-').map(Number);
  return Date.UTC(year, month - 1, day) / 86_400_000;
};

/** The date `days` after `date` (before it when negative). Dates are YYYY-MM-DD. */
export const addDays = (date: string, days: number) =>
  new Date((dayNumber(date) + days) * 86_400_000).toISOString().slice(0, 10);

/** Calendar days from `from` (exclusive) to `to` (inclusive); 0 when to <= from. Dates are YYYY-MM-DD. */
export function daysBetween(from: string, to: string): number {
  const days = dayNumber(to) - dayNumber(from);
  return Number.isNaN(days) ? 0 : Math.max(0, days); // a date still being typed is not a day yet
}

/** The engine rolls each open day from the business date up to, not including, the target. */
export function dayEndsSummary(businessDate: string, to: string): string {
  if (!to) return 'Choose a target date.';
  const count = daysBetween(businessDate, to);
  if (count <= 0) return 'The business date is already ' + businessDate + '.';
  return `Runs day ends from ${businessDate} to ${addDays(to, -1)} (${count} ${count === 1 ? 'day' : 'days'})`;
}

export const postSummary = (typeLabel: string, amountText: string, valueDate: string) =>
  `Posts ${typeLabel}${amountText ? ' of ' + amountText : ''} on ${valueDate}.`;

export const propertySummary = (label: string, valueText: string, from: string) =>
  `Sets ${label} to ${valueText} from ${from}.`;

export const dateSummary = (label: string, value: string, from: string) =>
  `Moves ${label} to ${value} from ${from}.`;

export const forecastSummary = (to: string, businessDate?: string) => businessDate
  ? `Projects from business date ${businessDate} through ${to}. The account is not changed.`
  : `Projects the account through ${to}.`;

export const solveSummary = (from: string, fixedCount: number, live = false) =>
  `Solves instalments from ${from}` + (fixedCount ? `, keeping ${fixedCount} fixed` : '') + '.' +
  (live ? ' Posted instalments stay as they are.' : '');
