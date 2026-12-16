import type { Comparison } from '../account-api';
import type { Configuration } from './configuration-doc';
import { SECTIONS, sectionOf, type SectionId } from './studio-diagnostics';
import { shiftDecimal } from './rate-tables';

export interface ChangeItem { path: string; left: unknown; right: unknown; label: string }
export interface RateChange { table: string; date: string; rows: { tier: string; left?: string; right?: string }[] }
export interface ChangeGroup { section: SectionId; title: string; rates?: RateChange[]; items: ChangeItem[] }

const RATE_PATH = /^\/configuration\/rates\/(\d+)\/tiers\/([^/]+)\/(\d+)\/rate$/;
/** A whole tier added or removed. */
const TIER_PATH = /^\/configuration\/rates\/(\d+)\/tiers\/([^/]+)\/(\d+)$/;
/** A whole dated list of tiers added or removed. */
const DATE_PATH = /^\/configuration\/rates\/(\d+)\/tiers\/([^/]+)$/;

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

type Tier = { from?: unknown; to?: unknown; rate?: unknown };
type Tiers = Tier[];
const tiersOf = (doc: Configuration, index: number, date: string): Tiers | undefined => {
  const tiers = (doc.rates as { tiers?: Record<string, Tiers> }[] | undefined)?.[index]?.tiers?.[date];
  return Array.isArray(tiers) ? tiers : undefined;
};
const nameAt = (doc: Configuration, index: number) => (doc.rates as { name?: string }[] | undefined)?.[index]?.name;
const tableName = (left: Configuration, right: Configuration, index: number) =>
  String(nameAt(right, index) ?? nameAt(left, index) ?? 'rate table ' + (index + 1));
const isTier = (value: unknown): value is Tier => !!value && typeof value === 'object' && !Array.isArray(value);
const tierLabel = (tier: Tier) => {
  const to = tier.to === null || tier.to === undefined || tier.to === '' ? undefined : String(tier.to);
  return to === undefined ? `${String(tier.from ?? '')} and above` : `${String(tier.from ?? '')} – ${to}`;
};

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
  const entry = (index: number, date: string) => {
    const table = tableName(left, right, index);
    const tables = group('rates').rates ??= [];
    let found = tables.find(item => item.table === table && item.date === date);
    if (!found) tables.push(found = { table, date, rows: [] });
    return found;
  };
  const row = (tier: Tier, was: unknown, now: unknown): RateChange['rows'][number] => {
    const result: RateChange['rows'][number] = { tier: tierLabel(tier) };
    const l = percent(was), r = percent(now);
    if (l !== undefined) result.left = l;
    if (r !== undefined) result.right = r;
    return result;
  };
  /** One side of a whole-tier change: null when absent, undefined when it is not a tier. */
  const side = (value: unknown): Tier | null | undefined => value === null || value === undefined ? null : isTier(value) ? value : undefined;
  /** One side of a whole-date change: null when absent, undefined when it is not a list of tiers. */
  const list = (value: unknown): Tiers | null | undefined =>
    value === null || value === undefined ? null : Array.isArray(value) && value.every(isTier) ? value : undefined;
  for (const change of changes) {
    const rate = RATE_PATH.exec(change.path);
    const tier = rate && (tiersOf(right, Number(rate[1]), rate[2])?.[Number(rate[3])] ?? tiersOf(left, Number(rate[1]), rate[2])?.[Number(rate[3])]);
    if (rate && tier) {
      entry(Number(rate[1]), rate[2]).rows.push(row(tier, change.left, change.right));
      continue;
    }
    const whole = TIER_PATH.exec(change.path);
    const was = whole ? side(change.left) : undefined, now = whole ? side(change.right) : undefined;
    if (whole && was !== undefined && now !== undefined && (was || now)) {
      entry(Number(whole[1]), whole[2]).rows.push(row((now ?? was)!, was?.rate, now?.rate));
      continue;
    }
    const dated = DATE_PATH.exec(change.path);
    const before = dated ? list(change.left) : undefined, after = dated ? list(change.right) : undefined;
    if (dated && before !== undefined && after !== undefined && (before || after)) {
      const target = entry(Number(dated[1]), dated[2]);
      for (let i = 0; i < Math.max(before?.length ?? 0, after?.length ?? 0); i++) {
        target.rows.push(row((after?.[i] ?? before?.[i])!, before?.[i]?.rate, after?.[i]?.rate));
      }
      continue;
    }
    group(sectionOf(change.path)).items.push({ path: change.path, left: change.left, right: change.right, label: pathLabel(change.path) });
  }
  return SECTIONS.flatMap(({ id }) => groups.get(id) ?? []);
}
