// Renames a name everywhere it is used, in the engine configuration and the presentation document.
import type { Configuration, Rule } from './configuration-doc';
import { tokenize } from './expression-text';
import type { Presentation } from './presentation-doc';

export type NameKind =
  | 'position' | 'property' | 'date' | 'rate'
  | 'transaction_type' | 'schedule_type' | 'scheduled_transaction' | 'triggered_transaction';

type ExpressionKind = 'position' | 'property' | 'date' | 'rate';

/** True when `tokens[i]` is `<name>` in `account.<name>` (or `accountType.<name>.` for a rate). */
function isReference(tokens: ReturnType<typeof tokenize>, i: number, kind: ExpressionKind, name: string): boolean {
  const token = tokens[i];
  if (token.kind !== 'ident' || token.text !== name) return false;
  const root = kind === 'rate' ? 'accountType' : 'account';
  const dot = tokens[i - 1];
  const owner = tokens[i - 2];
  if (!dot || dot.text !== '.' || dot.kind !== 'punct' || !owner || owner.kind !== 'ident' || owner.text !== root) return false;
  const before = tokens[i - 3];
  if (before && before.text === '.' && before.kind === 'punct') return false;
  if (kind === 'rate') {
    const next = tokens[i + 1];
    if (!next || next.text !== '.' || next.kind !== 'punct') return false;
  }
  return true;
}

/** Rewrites `account.<from>` (or `accountType.<from>.` for a rate) by token ranges, keeping all other text. */
export function renameInExpression(source: string, kind: ExpressionKind, from: string, to: string): string {
  const tokens = tokenize(source);
  let out = '';
  let at = 0;
  tokens.forEach((token, i) => {
    if (!isReference(tokens, i, kind, from)) return;
    out += source.slice(at, token.start) + to;
    at = token.end;
  });
  return out + source.slice(at);
}

const mentions = (source: string | null | undefined, kind: ExpressionKind, name: string) => {
  if (typeof source !== 'string') return false;
  const tokens = tokenize(source);
  return tokens.some((_, i) => isReference(tokens, i, kind, name));
};

/**
 * What in the configuration still uses a position, property, date or rate: the names of the transaction types
 * (for a position in their rules), schedules, scheduled and triggered transactions, validations and
 * constraints whose expressions mention it, and `instalment` when the instalment names it. Each name once.
 */
export function usesOf(c: Configuration, kind: 'position' | 'property' | 'date' | 'rate', name: string): string[] {
  const found: string[] = [];
  const add = (use: string) => { if (!found.includes(use)) found.push(use); };
  const uses = (source: string | null | undefined) => mentions(source, kind, name);
  for (const t of c.transaction_types) {
    if (kind === 'position' && t.rules.some(([, position]) => position === name)) add(t.name);
    if ((t.validations ?? []).some(rule => uses(rule.expression))) add(t.name);
  }
  for (const s of c.schedule_types) {
    if ([s.interval_expression, s.start_date_expression, s.day_of_month_expression, s.end_date_expression, s.number_of_repeats_expression].some(uses)) add(s.name);
  }
  for (const s of c.scheduled_transactions) if (uses(s.amount_expression)) add(s.name);
  for (const t of c.triggered_transactions) if (uses(t.amount_expression)) add(t.name);
  for (const rule of Array.isArray(c.constraints) ? c.constraints : []) if (uses(rule.expression)) add(rule.name);
  const i = c.instalment;
  if (i && ((kind === 'position' && i.solve_for_zero === name) || (kind === 'date' && i.solve_for_date === name))) add('instalment');
  return found;
}

/**
 * What still uses a transaction type: scheduled and triggered transactions, the instalment, and what the
 * presentation names besides its label (the opening transaction, actions). Found with the same walk a rename does.
 */
export function transactionTypeUses(c: Configuration, p: Presentation | undefined, name: string): string[] {
  const found = [
    ...c.scheduled_transactions.filter(t => t.transaction_type === name).map(t => t.name),
    ...c.triggered_transactions.filter(t => t.trigger === name || t.generated === name).map(t => t.name),
    ...(c.instalment?.transaction_type === name ? ['the instalment'] : []),
  ];
  if (p) {
    const { transaction_types: _labels, ...rest } = p;
    const moved = renamePresentation(rest as Presentation, 'transaction_type', name, '\u0000');
    const before = renamePresentation(rest as Presentation, 'transaction_type', '\u0001', '\u0002');
    if (JSON.stringify(moved) !== JSON.stringify(before)) {
      const opening = JSON.stringify(rest.opening ?? null) !== JSON.stringify((moved as Presentation).opening ?? null);
      if (opening) found.push('the opening transaction');
      if (JSON.stringify(rest.actions ?? null) !== JSON.stringify((moved as Presentation).actions ?? null)) found.push('the presentation actions');
    }
  }
  return found;
}

const IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]*$/;
const KIND_WORDS: Record<NameKind, string> = {
  position: 'position', property: 'property', date: 'date', rate: 'rate',
  transaction_type: 'transaction type', schedule_type: 'schedule type',
  scheduled_transaction: 'scheduled transaction', triggered_transaction: 'triggered transaction',
};

function namesOf(c: Configuration, kind: NameKind): string[] {
  switch (kind) {
    case 'position': return c.positions;
    case 'property': return c.properties;
    case 'date': return c.dates;
    case 'rate': return c.rates.map(r => r.name);
    case 'transaction_type': return c.transaction_types.map(t => t.name);
    case 'schedule_type': return c.schedule_types.map(t => t.name);
    case 'scheduled_transaction': return c.scheduled_transactions.map(t => t.name);
    case 'triggered_transaction': return c.triggered_transactions.map(t => t.name);
  }
}

function problemWith(c: Configuration, kind: NameKind, to: string): string | undefined {
  const strict = kind === 'position' || kind === 'property' || kind === 'date' || kind === 'rate';
  if (strict && !IDENTIFIER.test(to)) return 'Use letters, digits and _ only, starting with a letter or _.';
  if (!strict && to.trim() === '') return 'Enter a name.';
  if ((kind === 'position' || kind === 'property' || kind === 'date') && to === 'start_date') return 'start_date is reserved.';
  if (namesOf(c, kind).includes(to)) return `Another ${KIND_WORDS[kind]} is named ${to}.`;
  // The engine resolves a clash in the account namespace silently, so expressions would change meaning.
  if (kind === 'position' || kind === 'property' || kind === 'date') {
    if ([...c.positions, ...c.properties, ...c.dates].includes(to)) return `Another name in account.* is already ${to}.`;
  }
  return undefined;
}

const swap = (value: string, from: string, to: string) => (value === from ? to : value);

/** Rebuilds an object with one key renamed, in the same position. */
function renameKey<T>(map: Record<string, T> | undefined, from: string, to: string): Record<string, T> | undefined {
  if (!map || !(from in map)) return map;
  return Object.fromEntries(Object.entries(map).map(([k, v]) => [swap(k, from, to), v]));
}

function renameConfiguration(c: Configuration, kind: NameKind, from: string, to: string): Configuration {
  const expr = (s: string) => (kind === 'position' || kind === 'property' || kind === 'date' || kind === 'rate'
    ? renameInExpression(s, kind, from, to) : s);
  const optExpr = (s: string | null | undefined) => (typeof s === 'string' ? expr(s) : s);
  const rule = (r: Rule): Rule => ({ ...r, expression: expr(r.expression) });
  const out: Configuration = { ...c };
  out.transaction_types = c.transaction_types.map(t => ({
    ...t,
    name: kind === 'transaction_type' ? swap(t.name, from, to) : t.name,
    rules: kind === 'position' ? t.rules.map(([op, p]) => [op, swap(p, from, to)] as typeof t.rules[number]) : t.rules,
    ...(t.validations ? { validations: t.validations.map(rule) } : {}),
  }));
  out.schedule_types = c.schedule_types.map(s => ({
    ...s,
    name: kind === 'schedule_type' ? swap(s.name, from, to) : s.name,
    interval_expression: expr(s.interval_expression),
    start_date_expression: expr(s.start_date_expression),
    ...('end_date_expression' in s ? { end_date_expression: optExpr(s.end_date_expression) } : {}),
    ...('day_of_month_expression' in s ? { day_of_month_expression: optExpr(s.day_of_month_expression) } : {}),
    ...('number_of_repeats_expression' in s ? { number_of_repeats_expression: optExpr(s.number_of_repeats_expression) } : {}),
  }));
  out.scheduled_transactions = c.scheduled_transactions.map(s => ({
    ...s,
    name: kind === 'scheduled_transaction' ? swap(s.name, from, to) : s.name,
    schedule: kind === 'schedule_type' ? swap(s.schedule, from, to) : s.schedule,
    transaction_type: kind === 'transaction_type' ? swap(s.transaction_type, from, to) : s.transaction_type,
    amount_expression: expr(s.amount_expression),
  }));
  out.triggered_transactions = c.triggered_transactions.map(t => ({
    ...t,
    name: kind === 'triggered_transaction' ? swap(t.name, from, to) : t.name,
    trigger: kind === 'transaction_type' ? swap(t.trigger, from, to) : t.trigger,
    generated: kind === 'transaction_type' ? swap(t.generated, from, to) : t.generated,
    amount_expression: expr(t.amount_expression),
  }));
  out.rates = c.rates.map(r => (kind === 'rate' ? { ...r, name: swap(r.name, from, to) } : r));
  if (c.instalment) {
    const i = c.instalment;
    out.instalment = {
      ...i,
      schedule: kind === 'schedule_type' ? swap(i.schedule, from, to) : i.schedule,
      transaction_type: kind === 'transaction_type' ? swap(i.transaction_type, from, to) : i.transaction_type,
      solve_for_zero: kind === 'position' ? swap(i.solve_for_zero, from, to) : i.solve_for_zero,
      solve_for_date: kind === 'date' ? swap(i.solve_for_date, from, to) : i.solve_for_date,
    };
  }
  if (Array.isArray(c.constraints)) out.constraints = c.constraints.map(rule);
  if (kind === 'position') {
    out.positions = c.positions.map(p => swap(p, from, to));
    if (c.replay_minimums) out.replay_minimums = renameKey(c.replay_minimums, from, to);
  }
  if (kind === 'property') out.properties = c.properties.map(p => swap(p, from, to));
  if (kind === 'date') out.dates = c.dates.map(p => swap(p, from, to));
  return out;
}

type Json = Record<string, unknown>;
const isObject = (v: unknown): v is Json => Boolean(v) && typeof v === 'object' && !Array.isArray(v);

/** Names a transaction type directly (a fixed source) or through a choice field's options. */
function renameOpeningTransactionType(opening: Json, from: string, to: string): Json {
  const tx = opening.opening_transaction;
  if (!isObject(tx)) return opening;
  const type = tx.transaction_type;
  if (typeof type === 'string') return { ...opening, opening_transaction: { ...tx, transaction_type: swap(type, from, to) } };
  if (!isObject(type)) return opening;
  if (type.source === 'fixed' && typeof type.value === 'string') {
    return { ...opening, opening_transaction: { ...tx, transaction_type: { ...type, value: swap(type.value, from, to) } } };
  }
  if (type.source === 'field' && typeof type.field === 'string' && Array.isArray(opening.fields)) {
    const fields = opening.fields.map((f: unknown) => {
      if (!isObject(f) || f.id !== type.field || !Array.isArray(f.options)) return f;
      const options = f.options.map((o: unknown) => (isObject(o) && typeof o.value === 'string' ? { ...o, value: swap(o.value, from, to) } : o));
      const renamedDefault = typeof f.default === 'string' ? { default: swap(f.default, from, to) } : {};
      const renamedFixed = typeof f.fixed === 'string' ? { fixed: swap(f.fixed, from, to) } : {};
      return { ...f, options, ...renamedDefault, ...renamedFixed };
    });
    return { ...opening, fields };
  }
  return opening;
}

function renamePresentation(p: Presentation, kind: NameKind, from: string, to: string): Presentation {
  const out: Json = { ...p };
  const labelKey = kind === 'position' ? 'positions' : kind === 'property' ? 'properties'
    : kind === 'date' ? 'dates' : kind === 'transaction_type' ? 'transaction_types' : undefined;
  if (labelKey && isObject(out[labelKey])) out[labelKey] = renameKey(out[labelKey] as Record<string, unknown>, from, to);

  if (isObject(out.opening)) {
    let opening: Json = out.opening;
    if ((kind === 'property' || kind === 'date') && isObject(opening[kind === 'property' ? 'properties' : 'dates'])) {
      const key = kind === 'property' ? 'properties' : 'dates';
      opening = { ...opening, [key]: renameKey(opening[key] as Record<string, unknown>, from, to) };
    }
    if (kind === 'transaction_type') opening = renameOpeningTransactionType(opening, from, to);
    out.opening = opening;
  }

  if (kind === 'position' && isObject(out.overview)) {
    const o: Json = { ...out.overview };
    if (Array.isArray(o.featured_positions)) o.featured_positions = o.featured_positions.map(x => (typeof x === 'string' ? swap(x, from, to) : x));
    if (typeof o.summary_position === 'string') o.summary_position = swap(o.summary_position, from, to);
    if (isObject(o.chart) && Array.isArray(o.chart.lines)) {
      o.chart = { ...o.chart, lines: o.chart.lines.map((l: unknown) => (isObject(l) && Array.isArray(l.positions)
        ? { ...l, positions: l.positions.map(x => (typeof x === 'string' ? swap(x, from, to) : x)) } : l)) };
    }
    out.overview = o;
  }
  if (kind === 'property' && isObject(out.overview) && isObject(out.overview.chart) && typeof out.overview.chart.limit === 'string') {
    out.overview = { ...out.overview, chart: { ...out.overview.chart, limit: swap(out.overview.chart.limit, from, to) } };
  }
  if (kind === 'date' && isObject(out.overview) && isObject(out.overview.chart) && isObject(out.overview.chart.future) && typeof out.overview.chart.future.until === 'string') {
    out.overview = { ...out.overview, chart: { ...out.overview.chart, future: { until: swap(out.overview.chart.future.until, from, to) } } };
  }
  if (kind === 'transaction_type' && isObject(out.overview) && isObject(out.overview.chart) && Array.isArray(out.overview.chart.areas)) {
    const o: Json = { ...out.overview };
    const chart = out.overview.chart as Json & { areas: unknown[] };
    const names = (v: unknown) => (Array.isArray(v) ? v.map(x => (typeof x === 'string' ? swap(x, from, to) : x)) : v);
    o.chart = { ...chart, areas: chart.areas.map((a: unknown) => (isObject(a) ? { ...a, add: names(a.add), ...(a.subtract ? { subtract: names(a.subtract) } : {}) } : a)) };
    out.overview = o;
  }
  if (kind === 'position' && isObject(out.ledger) && Array.isArray(out.ledger.columns)) {
    out.ledger = { ...out.ledger, columns: out.ledger.columns.map(c => (c === `running:${from}` ? `running:${to}` : c)) };
  }
  if ((kind === 'property' || kind === 'date' || kind === 'transaction_type') && Array.isArray(out.actions)) {
    const member = kind === 'transaction_type' ? 'transaction_type' : kind;
    out.actions = out.actions.map((a: unknown) => (isObject(a) && typeof a[member] === 'string' ? { ...a, [member]: swap(a[member] as string, from, to) } : a));
  }
  return out as Presentation;
}

export function rename(
  configuration: Configuration, presentation: Presentation | undefined, kind: NameKind, from: string, to: string,
): { configuration: Configuration; presentation: Presentation | undefined } | { problem: string } {
  if (from === to) return { configuration, presentation };
  const problem = problemWith(configuration, kind, to);
  if (problem) return { problem };
  return {
    configuration: renameConfiguration(configuration, kind, from, to),
    presentation: presentation ? renamePresentation(presentation, kind, from, to) : presentation,
  };
}
