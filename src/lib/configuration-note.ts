import type { Configuration } from './configuration-doc';
import { same } from './presentation-doc';
import { changedTables } from './rate-tables';

const LISTS = ['transaction_types', 'scheduled_transactions', 'triggered_transactions'] as const;
const NAME_KINDS = [['positions', 'position'], ['properties', 'property'], ['dates', 'date']] as const;
const SETTINGS = ['version', 'compatible_versions', 'max_back_value_days', 'replay_minimums'] as const;

function namesNote(before: Configuration | undefined, after: Configuration): string[] {
  const [added_, removed_, renamed_]: string[][] = [[], [], []];
  const kinds: [string[], string[], string][] = NAME_KINDS.map(([key, kind]) => [before?.[key] ?? [], after[key] ?? [], kind]);
  kinds.push([(before?.rates ?? []).map(r => r.name), (after.rates ?? []).map(r => r.name), 'rate']);
  for (const [a, b, kind] of kinds) {
    const added = b.filter(n => !a.includes(n));
    const removed = a.filter(n => !b.includes(n));
    // A rename is a name that vanished and a new one that appeared at the same index.
    const renames = removed.flatMap((from): [string, string][] => {
      const to = b[a.indexOf(from)];
      return to !== undefined && added.includes(to) ? [[from, to]] : [];
    });
    for (const n of added) if (!renames.some(r => r[1] === n)) added_.push(`added ${kind} ${n}`);
    for (const n of removed) if (!renames.some(r => r[0] === n)) removed_.push(`removed ${kind} ${n}`);
    for (const [from, to] of renames) renamed_.push(`renamed ${kind} ${from} to ${to}`);
  }
  return [...added_, ...removed_, ...renamed_];
}

function listNote(a: { name: string }[], b: { name: string }[], order: 'removed-first' | 'changed-first'): string[] {
  const old = new Map<string, unknown>(a.map(i => [i.name, i]));
  const now = new Map<string, unknown>(b.map(i => [i.name, i]));
  const added = b.filter(i => !old.has(i.name)).map(i => `added ${i.name}`);
  const removed = a.filter(i => !now.has(i.name)).map(i => `removed ${i.name}`);
  const changed = b.filter(i => old.has(i.name) && !same(old.get(i.name), i)).map(i => `changed ${i.name}`);
  return order === 'removed-first' ? [...added, ...removed, ...changed] : [...added, ...changed, ...removed];
}

function transactionsNote(before: Configuration | undefined, after: Configuration): string {
  const phrases: string[] = [];
  for (const key of LISTS) phrases.push(...listNote(before?.[key] ?? [], after[key] ?? [], 'removed-first'));
  return phrases.length ? `Transactions: ${phrases.join('; ')}` : '';
}

/** Describes added, removed and changed names, schedules, transactions, rates, instalment, constraints and settings. */
export function configurationNote(before: Configuration | undefined, after: Configuration): string {
  if (!before) return transactionsNote(undefined, after);
  const clauses: string[] = [];
  const names = namesNote(before, after);
  if (names.length) clauses.push(`Names: ${names.join('; ')}`);
  const schedules = listNote(before?.schedule_types ?? [], after.schedule_types ?? [], 'removed-first');
  if (schedules.length) clauses.push(`Schedules: ${schedules.join('; ')}`);
  const transactions = transactionsNote(before, after);
  if (transactions) clauses.push(transactions);
  // A table that is new is only a name above; one that exists on both sides and differs is named here.
  const known = new Set((before.rates ?? []).map(rate => rate.name));
  const rates = changedTables(before.rates, after.rates).filter(name => known.has(name));
  if (rates.length) clauses.push(`Rates: ${rates.join(', ')}`);
  if (!same(before?.instalment ?? null, after.instalment ?? null)) clauses.push('Instalment: changed');
  const constraints = listNote(before?.constraints ?? [], after.constraints ?? [], 'changed-first');
  if (constraints.length) clauses.push(`Constraints: ${constraints.join('; ')}`);
  if (SETTINGS.some(k => !same(before?.[k] ?? null, after[k] ?? null))) clauses.push('Settings: changed');
  return clauses.join('; ');
}
