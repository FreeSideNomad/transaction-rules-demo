export type MeasureKind = 'position' | 'first_payment' | 'total_payments';

/** `live`: both sides ran through a date, so the first payment is the first unposted one after it. */
export function measureLabel(kind: MeasureKind, name: string, positionLabel: (name: string) => string, live = false) {
  return kind === 'position' ? positionLabel(name) : kind === 'first_payment' ? (live ? 'Next payment' : 'First payment') : 'Total of payments';
}

/** Reads the sign of a decimal string; amounts are never converted to numbers. */
export function isPositiveAmount(amount: string) {
  return !amount.startsWith('-') && /[1-9]/.test(amount);
}

/** The server's difference; the formatter adds the sign. */
export function signedDifference(difference: string | null, format: (amount: string, signed: boolean) => string) {
  if (difference === null) return '—';
  return format(difference, true);
}

export function compactJson(value: unknown, limit = 80) {
  if (value === null || value === undefined) return '—';
  const text = JSON.stringify(value);
  return text.length > limit ? text.slice(0, limit - 1) + '…' : text;
}

/** The lineages whose label another lineage shares. */
export function collidingLineages(rows: { lineage: string; label: string }[]) {
  const byLabel = new Map<string, Set<string>>();
  for (const { lineage, label } of rows) byLabel.set(label, new Set([...byLabel.get(label) ?? [], lineage]));
  return new Set([...byLabel.values()].filter(set => set.size > 1).flatMap(set => [...set]));
}

/** Words for the sign of the server's right-minus-left difference, so a delta never relies on colour. */
export function differenceNote(difference: string | null, rightLabel: string) {
  if (difference === null) return 'not on both accounts';
  if (isPositiveAmount(difference)) return 'more on ' + rightLabel;
  return difference.startsWith('-') && /[1-9]/.test(difference) ? 'less on ' + rightLabel : 'no difference';
}

/** An amount with its sign turned, for reading a right-minus-left difference from the left side. */
export function negateAmount(amount: string) {
  if (!isPositiveAmount(amount) && !amount.startsWith('-')) return amount;
  return amount.startsWith('-') ? amount.slice(1) : '-' + amount;
}
