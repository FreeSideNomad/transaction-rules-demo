import type { Configuration } from './configuration-doc';
import { same } from './presentation-doc';

const LISTS = ['transaction_types', 'scheduled_transactions', 'triggered_transactions'] as const;

/** Describes added, removed and changed transactions, matched by name. */
export function configurationNote(before: Configuration | undefined, after: Configuration): string {
  const phrases: string[] = [];
  for (const key of LISTS) {
    const a = before?.[key] ?? [];
    const b = after[key] ?? [];
    const old = new Map<string, unknown>(a.map(i => [i.name, i]));
    const now = new Map<string, unknown>(b.map(i => [i.name, i]));
    for (const i of b) if (!old.has(i.name)) phrases.push(`added ${i.name}`);
    for (const i of a) if (!now.has(i.name)) phrases.push(`removed ${i.name}`);
    for (const i of b) if (old.has(i.name) && !same(old.get(i.name), i)) phrases.push(`changed ${i.name}`);
  }
  return phrases.length ? `Transactions: ${phrases.join('; ')}` : '';
}
