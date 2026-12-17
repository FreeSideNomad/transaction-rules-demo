import type { components } from '../api/schema';
import { prune, type Action, type Field, type Group, type Label, type Opening, type Presentation, type Source, type Step, type TransactionLabel } from './presentation-doc';

type S = components['schemas'];

function withOpening(doc: Presentation, change: (opening: Opening) => Opening): Presentation {
  return prune({ ...doc, opening: change(doc.opening ?? {}) });
}

function swap<T>(items: T[], index: number, delta: -1 | 1): T[] {
  const target = index + delta;
  if (index < 0 || index >= items.length || target < 0 || target >= items.length) return items;
  const next = [...items];
  [next[index], next[target]] = [next[target], next[index]];
  return next;
}

export function updateOpening(doc: Presentation, patch: Partial<Opening>): Presentation {
  return withOpening(doc, opening => ({ ...opening, ...patch }));
}

/** The modes chosen once `mode` is ticked or unticked, in the offered order; undefined when every offered mode is chosen, which the document leaves out. */
export function toggleMode<M extends string>(offered: readonly M[], chosen: readonly M[], mode: M, on: boolean): M[] | undefined {
  const next = offered.filter(item => item === mode ? on : chosen.includes(item));
  return next.length === offered.length ? undefined : next;
}

/** The last chosen mode cannot be unticked: an account must open in some mode. */
export const modeLocked = <M extends string>(chosen: readonly M[], mode: M): boolean => chosen.includes(mode) && chosen.length === 1;

export function addField(doc: Presentation, field: Field): Presentation {
  return withOpening(doc, opening => {
    const layout = opening.layout;
    const next: Opening = { ...opening, fields: [...(opening.fields ?? []), field] };
    if (layout && layout.length > 0) {
      const last = layout.length - 1;
      next.layout = layout.map((g, i) => (i === last ? { ...g, fields: [...g.fields, field.id] } : g));
    }
    return next;
  });
}

export function removeField(doc: Presentation, index: number): Presentation {
  return withOpening(doc, opening => {
    const fields = opening.fields ?? [];
    const removed = fields[index];
    if (!removed) return opening;
    const next: Opening = { ...opening, fields: fields.filter((_, i) => i !== index) };
    if (opening.layout) next.layout = opening.layout.map(g => ({ ...g, fields: g.fields.filter(id => id !== removed.id) }));
    return next;
  });
}

export function moveField(doc: Presentation, index: number, delta: -1 | 1): Presentation {
  return withOpening(doc, opening => ({ ...opening, fields: swap(opening.fields ?? [], index, delta) }));
}

function renameInSource(source: Source, from: string, to: string): Source {
  switch (source.source) {
    case 'field': return source.field === from ? { ...source, field: to } : source;
    case 'date_offset': {
      const next = { ...source, from: renameInSource(source.from, from, to) };
      for (const k of ['years', 'months', 'days'] as const) {
        const s = source[k];
        if (s) next[k] = renameInSource(s, from, to);
      }
      return next;
    }
    case 'percent': return { ...source, of: renameInSource(source.of, from, to) };
    default: return source;
  }
}

function renameInMap(map: Record<string, Source> | undefined, from: string, to: string) {
  if (!map) return map;
  return Object.fromEntries(Object.entries(map).map(([k, s]) => [k, renameInSource(s, from, to)]));
}

function renameInStep(step: Step, from: string, to: string): Step {
  switch (step.kind) {
    case 'solve': {
      const next: Step = { ...step, from: renameInSource(step.from, from, to) };
      if (step.fixed) {
        next.fixed = step.fixed.map(entry => ({
          ...entry,
          ...(entry.count ? { count: renameInSource(entry.count, from, to) } : {}),
          amount: renameInSource(entry.amount, from, to),
        }));
      }
      return next;
    }
    case 'advance': return { ...step, to: renameInSource(step.to, from, to) };
    case 'override': {
      const next: Step = { ...step, from: renameInSource(step.from, from, to), change: renameInChange(step.change, from, to) };
      if (step.to) next.to = renameInSource(step.to, from, to);
      return next;
    }
  }
}

/** An override's tier rates may be sources; the rest of the change passes through. */
function renameInChange(change: Extract<Step, { kind: 'override' }>['change'], from: string, to: string) {
  if (!('tiers' in change) || !Array.isArray(change.tiers)) return change;
  const tiers = (change.tiers as { rate: string | Source }[]).map(tier =>
    (typeof tier.rate === 'string' ? tier : { ...tier, rate: renameInSource(tier.rate, from, to) }));
  return { ...change, tiers } as typeof change;
}

function renameReferences(opening: Opening, from: string, to: string): Opening {
  const next: Opening = { ...opening };
  if (opening.layout) next.layout = opening.layout.map(g => ({ ...g, fields: g.fields.map(id => (id === from ? to : id)) }));
  if (opening.properties) next.properties = renameInMap(opening.properties, from, to);
  if (opening.dates) next.dates = renameInMap(opening.dates, from, to);
  const tx = opening.opening_transaction;
  if (tx) {
    next.opening_transaction = {
      transaction_type: typeof tx.transaction_type === 'string' ? tx.transaction_type : renameInSource(tx.transaction_type, from, to),
      amount: renameInSource(tx.amount, from, to),
    };
  }
  if (opening.steps) {
    next.steps = opening.steps.map(s => renameInStep(s, from, to));
  }
  return next;
}

export function updateField(doc: Presentation, index: number, patch: Partial<Field>): Presentation {
  return withOpening(doc, opening => {
    const fields = opening.fields ?? [];
    const current = fields[index];
    if (!current) return opening;
    const updated = { ...current, ...patch } as Field;
    let next: Opening = { ...opening, fields: fields.map((f, i) => (i === index ? updated : f)) };
    if (updated.id !== current.id) next = renameReferences(next, current.id, updated.id);
    return next;
  });
}

export function newFieldId(doc: Presentation): string {
  const used = new Set((doc.opening?.fields ?? []).map(f => f.id));
  let n = 1;
  while (used.has(`field_${n}`)) n++;
  return `field_${n}`;
}

export function setSource(doc: Presentation, kind: 'properties' | 'dates', name: string, source: Source | undefined): Presentation {
  return withOpening(doc, opening => {
    const map = { ...(opening[kind] ?? {}) };
    if (source) map[name] = source; else delete map[name];
    return { ...opening, [kind]: map };
  });
}

export function addGroup(doc: Presentation): Presentation {
  return withOpening(doc, opening => {
    const layout = opening.layout ?? [];
    return { ...opening, layout: [...layout, { title: `Section ${layout.length + 1}`, fields: [] }] };
  });
}

/** Adds a group; the first one takes every field, so adding it hides none of the fields the form listed by default. */
export function addGroupKeepingFields(doc: Presentation): Presentation {
  const first = (doc.opening?.layout ?? []).length === 0;
  const next = addGroup(doc);
  return first ? updateGroup(next, 0, { fields: (doc.opening?.fields ?? []).map(f => f.id) }) : next;
}

export function removeGroup(doc: Presentation, index: number): Presentation {
  return withOpening(doc, opening => ({ ...opening, layout: (opening.layout ?? []).filter((_, i) => i !== index) }));
}

export function moveGroup(doc: Presentation, index: number, delta: -1 | 1): Presentation {
  return withOpening(doc, opening => ({ ...opening, layout: swap(opening.layout ?? [], index, delta) }));
}

export function updateGroup(doc: Presentation, index: number, patch: Partial<Group>): Presentation {
  return withOpening(doc, opening => ({
    ...opening,
    layout: (opening.layout ?? []).map((g, i) => (i === index ? { ...g, ...patch } : g)),
  }));
}

/** Puts a field in one group (at its end), or in none; a document without groups is left as it is. */
export function placeField(doc: Presentation, id: string, group: number | undefined): Presentation {
  if (!doc.opening?.layout?.length) return doc;
  return withOpening(doc, opening => ({
    ...opening,
    layout: (opening.layout ?? []).map((g, i) => ({ ...g, fields: [...g.fields.filter(f => f !== id), ...(i === group ? [id] : [])] })),
  }));
}

export function setOpeningTransaction(doc: Presentation, transaction: S['OpeningTransaction'] | undefined): Presentation {
  return withOpening(doc, opening => ({ ...opening, opening_transaction: transaction }));
}

export function setSteps(doc: Presentation, steps: Step[]): Presentation {
  return withOpening(doc, opening => ({ ...opening, steps }));
}

export type LabelKind = 'positions' | 'properties' | 'dates';

export function moveItem<T>(list: T[], index: number, delta: -1 | 1): T[] {
  return swap(list, index, delta);
}

export function setAccountType(doc: Presentation, patch: Partial<Label>): Presentation {
  return prune({ ...doc, account_type: { ...(doc.account_type ?? {}), ...patch } });
}

export function setLabel(doc: Presentation, kind: LabelKind, name: string, patch: Partial<Label>): Presentation {
  const map = { ...(doc[kind] ?? {}) };
  map[name] = { ...(map[name] ?? {}), ...patch };
  return prune({ ...doc, [kind]: map });
}

export function setTransactionLabel(doc: Presentation, name: string, patch: Partial<TransactionLabel>): Presentation {
  const map = { ...(doc.transaction_types ?? {}) };
  map[name] = { ...(map[name] ?? {}), ...patch };
  return prune({ ...doc, transaction_types: map });
}

export function setOverview(doc: Presentation, patch: Partial<NonNullable<Presentation['overview']>>): Presentation {
  return prune({ ...doc, overview: { ...(doc.overview ?? {}), ...patch } });
}

/** A chart line's positions with `position` turned on or off, in the type's position order
 * (names the type no longer has stay, at the end). The last position stays: a line sums at least one. */
export function toggleLinePosition(current: string[] | undefined, position: string, on: boolean, order: string[]): string[] {
  const chosen = new Set(current ?? []);
  if (on) chosen.add(position); else if (chosen.size > 1) chosen.delete(position);
  return [...order.filter(name => chosen.has(name)), ...[...chosen].filter(name => !order.includes(name))];
}

/** An id for a new chart line that no line or area has, nor `limit`, the series a chart's limit draws. */
export function newChartLineId(chart: NonNullable<Presentation['overview']>['chart'] | undefined): string {
  const taken = new Set([...(chart?.lines ?? []), ...(chart?.areas ?? [])].map(series => series.id));
  if (chart?.limit) taken.add('limit');
  let n = (chart?.lines?.length ?? 0) + 1;
  while (taken.has(`line${n}`)) n += 1;
  return `line${n}`;
}

export function setActions(doc: Presentation, actions: Action[] | undefined): Presentation {
  const next = { ...doc };
  if (actions) next.actions = actions; else delete next.actions;
  return prune(next);
}

export const actionInputs: Record<Action['kind'], string[]> = {
  post: ['amount', 'value_date'],
  advance: ['to'],
  forecast: ['to'],
  solve: ['from'],
  property: ['from', 'value'],
  date: ['from', 'value'],
  override: [],
};

export function setActionKind(action: Action, kind: Action['kind']): Action {
  const { transaction_type, property, date, inputs, ...rest } = action;
  const next: Action = { ...rest, kind };
  if (kind === 'post' && transaction_type !== undefined) next.transaction_type = transaction_type;
  if (kind === 'property' && property !== undefined) next.property = property;
  if (kind === 'date' && date !== undefined) next.date = date;
  if (inputs) {
    const kept = Object.fromEntries(Object.entries(inputs).filter(([k]) => actionInputs[kind].includes(k)));
    if (Object.keys(kept).length) next.inputs = kept;
  }
  return next;
}

export function setLedger(doc: Presentation, patch: Partial<NonNullable<Presentation['ledger']>>): Presentation {
  return prune({ ...doc, ledger: { ...(doc.ledger ?? {}), ...patch } });
}

export function setSchedule(doc: Presentation, patch: Partial<NonNullable<Presentation['schedule']>>): Presentation {
  return prune({ ...doc, schedule: { ...(doc.schedule ?? {}), ...patch } });
}
