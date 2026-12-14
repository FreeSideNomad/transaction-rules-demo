import type { AccountPosting } from '../account-api';
import { normalizeDecimal } from './account-money';

function bySequence(a: AccountPosting, b: AccountPosting): number {
  const x = BigInt(a.sequence);
  const y = BigInt(b.sequence);
  return x < y ? -1 : x > y ? 1 : 0;
}

export function childrenBySequence(rows: AccountPosting[]): Map<string, AccountPosting[]> {
  const map = new Map<string, AccountPosting[]>();
  for (const row of [...rows].sort(bySequence)) {
    if (row.parent === null) continue;
    const list = map.get(row.parent);
    if (list) list.push(row);
    else map.set(row.parent, [row]);
  }
  return map;
}

export function parentOf(rows: AccountPosting[], row: AccountPosting): AccountPosting | undefined {
  if (row.parent === null) return undefined;
  return rows.find((candidate) => candidate.sequence === row.parent);
}

/** Names of positions whose running value differs from the previous posting in sequence order. */
export function movedPositions(rows: AccountPosting[], row: AccountPosting): string[] {
  const ordered = [...rows].sort(bySequence);
  const index = ordered.findIndex((candidate) => candidate.sequence === row.sequence);
  const before = index > 0 ? ordered[index - 1] : undefined;
  const names = new Set([...Object.keys(row.positions ?? {}), ...Object.keys(before?.positions ?? {})]);
  return [...names]
    .filter((name) =>
      normalizeDecimal(row.positions?.[name] ?? '0') !== normalizeDecimal(before?.positions?.[name] ?? '0'))
    .sort();
}
