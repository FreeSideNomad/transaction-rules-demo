import type { Draft } from './studio-drafts';
import { compareDecimal, shiftDecimal } from './rate-tables';

type Source = Record<string, unknown>;
export type Piece =
  | { kind: 'identity'; description: string }
  | { kind: 'position'; name: string; label: string; unit: string; replay_minimum?: string }
  | { kind: 'property'; name: string; label: string; unit: string }
  | { kind: 'date'; name: string; label: string }
  | { kind: 'rate'; name: string; effective: string; tiers: { from: string; to: string; rate: string }[] }
  | { kind: 'calendar'; name: string }
  | { kind: 'schedule'; name: string; frequency: string; interval: string; start: string; end_type: string; end?: string; adjustment: string; calendar?: string }
  | { kind: 'transaction_type'; name: string; label: string; rules: [string, string][]; accrual?: boolean; maximum_precision?: boolean }
  | { kind: 'rule'; name: string; schedule: string; timing: string; transaction_type: string; amount: string }
  | { kind: 'trigger'; name: string; trigger: string; generated: string; amount: string }
  | { kind: 'constraint'; name: string; expression: string; reason: string }
  | { kind: 'instalment'; schedule: string; transaction_type: string; solve_for_zero_position: string; solve_for_date: string; timing: string }
  | { kind: 'field'; id: string; label: string; type: string; unit?: string; required?: boolean; min?: string; default?: string }
  | { kind: 'source'; target: string; value: Source }
  | { kind: 'opening_transaction'; transaction_type: string; amount: Source }
  | { kind: 'opening_step'; step: Source }
  | { kind: 'overview'; featured_positions: string[]; summary_position: string; summary_instalment_label?: string }
  | { kind: 'action'; id: string; action: string; label: string; transaction_type?: string }
  | { kind: 'schedule_view'; columns?: string[]; fixable: boolean };

export type DraftLike = Pick<Draft, 'configuration' | 'presentation' | 'bindings'>;
export type ChecklistItem = { label: string; held: boolean };

// The presentation document is typed by the API schema; pieces read it loosely by key.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Loose = Record<string, any>;

const text = (value: unknown) => (typeof value === 'string' ? value : '').trim();
const sameText = (a: unknown, b: unknown) => text(a) === text(b);
const sameExpression = (a: unknown, b: unknown) => text(a).replace(/\s+/g, '') === text(b).replace(/\s+/g, '');
function sameDecimal(a: unknown, b: unknown): boolean {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  try { return compareDecimal(a.trim(), b.trim()) === 0; } catch { return false; }
}
/** A value as text with object keys sorted, so equal documents compare equal whatever their key order. */
export function canonical(value: unknown): string {
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  if (value && typeof value === 'object') {
    return '{' + Object.keys(value).sort().map(key => JSON.stringify(key) + ':' + canonical((value as Loose)[key])).join(',') + '}';
  }
  return JSON.stringify(value);
}
const same = (a: unknown, b: unknown) => canonical(a) === canonical(b);
const byName = <T extends { name?: unknown }>(list: readonly T[] | undefined, name: string) => list?.find(item => item.name === name);

export function pieceHeld(piece: Piece, draft: DraftLike): boolean {
  const c = draft.configuration as Loose;
  const p = (draft.presentation ?? {}) as Loose;
  switch (piece.kind) {
    case 'identity': return sameText(p.account_type?.description, piece.description);
    case 'position': return c.positions.includes(piece.name)
      && sameText(p.positions?.[piece.name]?.label, piece.label) && p.positions?.[piece.name]?.unit === piece.unit
      && (piece.replay_minimum === undefined || sameDecimal(c.replay_minimums?.[piece.name], piece.replay_minimum));
    case 'property': return c.properties.includes(piece.name)
      && sameText(p.properties?.[piece.name]?.label, piece.label) && p.properties?.[piece.name]?.unit === piece.unit;
    case 'date': return c.dates.includes(piece.name) && sameText(p.dates?.[piece.name]?.label, piece.label);
    case 'rate': {
      const rows: Loose[] | undefined = byName(c.rates as Loose[], piece.name)?.tiers?.[piece.effective];
      if (!rows || rows.length !== piece.tiers.length) return false;
      return piece.tiers.every(tier => rows.some(row => sameDecimal(row.from, tier.from) && sameDecimal(row.to, tier.to)
        && sameDecimal(row.rate, shiftDecimal(tier.rate, -2))));
    }
    case 'calendar': return draft.bindings.some(binding => binding.name === piece.name);
    case 'schedule': {
      const s = byName(c.schedule_types as Loose[], piece.name);
      if (!s) return false;
      const end = piece.end_type === 'EndDate' ? s.end_date_expression : s.number_of_repeats_expression;
      return s.frequency === piece.frequency && sameExpression(s.interval_expression, piece.interval)
        && sameExpression(s.start_date_expression, piece.start) && s.end_type === piece.end_type
        && (piece.end === undefined || sameExpression(end, piece.end))
        && (s.business_day_adjustment ?? 'AnyDay') === piece.adjustment
        && (piece.calendar === undefined || (s.calendar_names ?? []).includes(piece.calendar));
    }
    case 'transaction_type': {
      const t = byName(c.transaction_types as Loose[], piece.name);
      return !!t && same(t.rules, piece.rules) && sameText(p.transaction_types?.[piece.name]?.label, piece.label)
        && (piece.accrual === undefined || Boolean(p.transaction_types?.[piece.name]?.accrual) === piece.accrual)
        && (piece.maximum_precision === undefined || Boolean(t.maximum_precision) === piece.maximum_precision);
    }
    case 'rule': {
      const r = byName(c.scheduled_transactions as Loose[], piece.name);
      return !!r && r.schedule === piece.schedule && r.timing === piece.timing && r.transaction_type === piece.transaction_type
        && sameExpression(r.amount_expression, piece.amount);
    }
    case 'trigger': {
      const r = byName(c.triggered_transactions as Loose[], piece.name);
      return !!r && r.trigger === piece.trigger && r.generated === piece.generated && sameExpression(r.amount_expression, piece.amount);
    }
    case 'constraint': {
      const r = byName(c.constraints as Loose[] | undefined, piece.name);
      return !!r && sameExpression(r.expression, piece.expression) && sameText(r.reason, piece.reason);
    }
    case 'instalment': {
      const i = c.instalment as Loose | null | undefined;
      return !!i && i.schedule === piece.schedule && i.transaction_type === piece.transaction_type
        && i.solve_for_zero_position === piece.solve_for_zero_position && i.solve_for_date === piece.solve_for_date && i.timing === piece.timing;
    }
    case 'field': {
      const f = (p.opening?.fields as Loose[] | undefined)?.find(item => item.id === piece.id);
      return !!f && sameText(f.label, piece.label) && f.type === piece.type
        && (piece.unit === undefined || f.unit === piece.unit)
        && (piece.required === undefined || Boolean(f.required) === piece.required)
        && (piece.min === undefined || sameDecimal(f.min, piece.min))
        && (piece.default === undefined || sameText(f.default, piece.default));
    }
    case 'source': {
      const [kind, name] = piece.target.split(':');
      return same(p.opening?.[kind === 'property' ? 'properties' : 'dates']?.[name], piece.value);
    }
    case 'opening_transaction': {
      const o = p.opening?.opening_transaction;
      return !!o && o.transaction_type === piece.transaction_type && same(o.amount, piece.amount);
    }
    case 'opening_step': return ((p.opening?.steps as unknown[] | undefined) ?? []).some(step => same(step, piece.step));
    // Until the author orders them, the engine features every position in order.
    case 'overview': return same(p.overview?.featured_positions ?? c.positions, piece.featured_positions)
      && p.overview?.summary_position === piece.summary_position
      && (piece.summary_instalment_label === undefined || sameText(p.overview?.summary_instalment?.label, piece.summary_instalment_label));
    // A piece's id is the tour's own key: the Studio names actions action_<k> and cannot rename them.
    case 'action': return ((p.actions as Loose[] | undefined) ?? []).some(a => actionMatches(piece, a));
    case 'schedule_view': return (piece.columns === undefined || same(p.schedule?.columns, piece.columns))
      && Boolean(p.schedule?.fixable) === piece.fixable;
  }
}

const sourceText = (value: Source): string => {
  if (value.source === 'field') return 'field ' + String(value.field);
  if (value.source === 'fixed') return String(value.value);
  if (value.source === 'opened_on') return 'the opening date';
  if (value.source === 'percent') return 'percent of ' + sourceText(value.of as Source);
  if (value.source === 'date_offset') {
    const parts = (['years', 'months', 'days'] as const).filter(unit => value[unit]).map(unit => sourceText(value[unit] as Source) + ' ' + unit);
    return sourceText(value.from as Source) + ' plus ' + parts.join(', ');
  }
  return canonical(value);
};

export function pieceLabel(piece: Piece): string {
  switch (piece.kind) {
    case 'identity': return 'Description: ' + piece.description;
    case 'position': return [piece.name, piece.label, piece.unit, piece.replay_minimum !== undefined ? 'replay minimum ' + piece.replay_minimum : ''].filter(Boolean).join(' · ');
    case 'property': return [piece.name, piece.label, piece.unit].join(' · ');
    case 'date': return [piece.name, piece.label].join(' · ');
    case 'rate': return `${piece.name} from ${piece.effective}: ` + piece.tiers.map(t => `${t.from}–${t.to} at ${t.rate}%`).join(', ');
    case 'calendar': return 'Calendar ' + piece.name;
    case 'schedule': return `${piece.name} · ${piece.frequency} every ${piece.interval} from ${piece.start}`
      + (piece.end ? ` to ${piece.end}` : '') + (piece.adjustment !== 'AnyDay' ? ` · ${piece.adjustment}` : '') + (piece.calendar ? ` (${piece.calendar})` : '');
    case 'transaction_type': return `${piece.name} · ${piece.label} · ` + piece.rules.map(([op, position]) => `${op} ${position}`).join(', ')
      + (piece.accrual ? ' · accrual' : '');
    case 'rule': return `${piece.name} · ${piece.schedule}, ${piece.timing} → ${piece.transaction_type} of ${piece.amount}`;
    case 'trigger': return `${piece.name} · when ${piece.trigger} → ${piece.generated} of ${piece.amount}`;
    case 'constraint': return `${piece.name} · ${piece.expression} · “${piece.reason}”`;
    case 'instalment': return `Instalment on ${piece.schedule} as ${piece.transaction_type}, ${piece.solve_for_zero_position} to 0 on ${piece.solve_for_date}`;
    case 'field': return [piece.id, piece.label, piece.type, piece.unit, piece.required ? 'required' : '', piece.default !== undefined ? 'default ' + piece.default : ''].filter(Boolean).join(' · ');
    case 'source': return `${piece.target} comes from ${sourceText(piece.value)}`;
    case 'opening_transaction': return `On opening, post ${piece.transaction_type} of ${sourceText(piece.amount)}`;
    case 'opening_step': return 'On opening, ' + String(piece.step.kind);
    case 'overview': return `Overview: ${piece.featured_positions.join(', ')}; summary ${piece.summary_position}`
      + (piece.summary_instalment_label ? `; “${piece.summary_instalment_label}”` : '');
    case 'action': return `Action ${piece.label} (${piece.action}${piece.transaction_type ? ' ' + piece.transaction_type : ''})`;
    case 'schedule_view': return `Schedule${piece.columns ? ': ' + piece.columns.join(', ') : ''}${piece.fixable ? ', instalments can be fixed' : ''}`;
  }
}

/** Whether an authored action is the one an action piece describes: same kind, label and transaction type. */
export function actionMatches(piece: Extract<Piece, { kind: 'action' }>, action: { kind?: unknown; label?: unknown; transaction_type?: unknown }): boolean {
  return action.kind === piece.action && sameText(action.label, piece.label)
    && (piece.transaction_type === undefined || action.transaction_type === piece.transaction_type);
}

/** Maps each action piece's tour key to the id of the published action it became. */
export function actionIds(pieces: readonly Piece[], actions: readonly { id: string; kind?: unknown; label?: unknown; transaction_type?: unknown }[]): Record<string, string> {
  const ids: Record<string, string> = {};
  for (const piece of pieces) if (piece.kind === 'action') {
    const found = actions.find(action => actionMatches(piece, action));
    if (found) ids[piece.id] = found.id;
  }
  return ids;
}

export function checklist(pieces: readonly Piece[], draft: DraftLike | undefined): ChecklistItem[] {
  return pieces.map(piece => ({ label: pieceLabel(piece), held: draft ? pieceHeld(piece, draft) : false }));
}

export function nextRunNumber(prefix: string, lineages: readonly string[]): number {
  const pattern = new RegExp('^' + prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '_(\\d+)$');
  return 1 + Math.max(0, ...lineages.map(lineage => Number(pattern.exec(lineage)?.[1] ?? 0)));
}

export function constraintReason(tour: { steps: { build?: unknown[] }[] }, name: string): string | undefined {
  for (const step of tour.steps) for (const piece of (step.build ?? []) as Piece[]) {
    if (piece.kind === 'constraint' && piece.name === name) return piece.reason;
  }
  return undefined;
}

/** What playback does to a featured-position list to make it `wanted`, in order: the shown entries to remove, then the names to add.
 *  Adding appends, so the entries kept must already be `wanted`'s start; any other order is removed and added again. */
export function featuredPlan(shown: readonly string[], wanted: readonly string[]): { remove: string[]; add: string[] } {
  const kept = shown.filter(name => wanted.includes(name));
  const prefix = kept.every((name, index) => wanted[index] === name);
  const remove = prefix ? shown.filter(name => !wanted.includes(name)) : [...shown];
  return { remove, add: wanted.slice(prefix ? kept.length : 0) };
}
