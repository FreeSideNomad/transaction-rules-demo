import type { Comparison } from '../account-api';
import type { Configuration } from './configuration-doc';
import { SECTIONS, sectionOf, type SectionId } from './studio-diagnostics';
import { shiftDecimal } from './rate-tables';

export interface ChangeItem { path: string; left: unknown; right: unknown; label: string }
export interface RateChange { table: string; date: string; rows: { tier: string; left?: string; right?: string }[] }
export interface ChangeGroup { section: SectionId; title: string; rates?: RateChange[]; items: ChangeItem[] }

const RATE_PATH = /^\/configuration\/rates\/(\d+)\/tiers\/([^/]+)\/(\d+)\/rate$/;

/** A rate as a percentage; anything that is not a decimal is kept as it is. */
function percent(value: unknown): string | undefined {
  if (value === null || value === undefined) return undefined;
  const text = String(value);
  try { return shiftDecimal(text, 2); } catch { return text; }
}

const words = (segment: string) => segment.replace(/_/g, ' ');

/** The last two named segments of a pointer, as words; a list index is added as the item's place in its list. */
export function pathLabel(path: string): string {
  const segments = path.split('/').slice(1).filter(Boolean);
  const named = segments.filter(segment => !/^\d+$/.test(segment)).slice(-2);
  const index = segments.findLast(segment => /^\d+$/.test(segment));
  const text = words(named.join(' ') || path);
  return text.charAt(0).toUpperCase() + text.slice(1) + (index === undefined ? '' : ' #' + (Number(index) + 1));
}

type Tiers = { from?: unknown; to?: unknown }[];
const tiersOf = (doc: Configuration, index: number, date: string): Tiers | undefined => {
  const tiers = (doc.rates as { tiers?: Record<string, Tiers> }[] | undefined)?.[index]?.tiers?.[date];
  return Array.isArray(tiers) ? tiers : undefined;
};
const tableName = (left: Configuration, right: Configuration, index: number) =>
  String((right.rates as { name?: string }[] | undefined)?.[index]?.name ?? (left.rates as { name?: string }[] | undefined)?.[index]?.name ?? 'rate table ' + (index + 1));

/**
 * Groups the server's changes by Studio section. A change to one tier's rate joins a tier table of its rate table
 * and date, shown in percent; every other change is an item with a readable label.
 */
export function groupChanges(changes: Comparison['changes'], left: Configuration, right: Configuration): ChangeGroup[] {
  const groups = new Map<SectionId, ChangeGroup>();
  const group = (section: SectionId) => {
    let found = groups.get(section);
    if (!found) groups.set(section, found = { section, title: SECTIONS.find(item => item.id === section)!.label, items: [] });
    return found;
  };
  for (const change of changes) {
    const rate = RATE_PATH.exec(change.path);
    const tier = rate && (tiersOf(right, Number(rate[1]), rate[2])?.[Number(rate[3])] ?? tiersOf(left, Number(rate[1]), rate[2])?.[Number(rate[3])]);
    if (rate && tier) {
      const target = group('rates');
      const table = tableName(left, right, Number(rate[1]));
      const tables = target.rates ??= [];
      let entry = tables.find(item => item.table === table && item.date === rate[2]);
      if (!entry) tables.push(entry = { table, date: rate[2], rows: [] });
      const row: RateChange['rows'][number] = { tier: `${String(tier.from ?? '')} – ${String(tier.to ?? '')}`.trimEnd() };
      const was = percent(change.left), now = percent(change.right);
      if (was !== undefined) row.left = was;
      if (now !== undefined) row.right = now;
      entry.rows.push(row);
      continue;
    }
    group(sectionOf(change.path)).items.push({ path: change.path, left: change.left, right: change.right, label: pathLabel(change.path) });
  }
  return SECTIONS.flatMap(({ id }) => groups.get(id) ?? []);
}
