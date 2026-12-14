import type { components } from '../api/schema';
import { prune, type Field, type Group, type Opening, type Presentation, type Source, type Step } from './presentation-doc';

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
    next.steps = opening.steps.map((s): Step => (s.kind === 'solve'
      ? { ...s, from: renameInSource(s.from, from, to) }
      : { ...s, to: renameInSource(s.to, from, to) }));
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

export function setOpeningTransaction(doc: Presentation, transaction: S['OpeningTransaction'] | undefined): Presentation {
  return withOpening(doc, opening => ({ ...opening, opening_transaction: transaction }));
}

export function setSteps(doc: Presentation, steps: Step[]): Presentation {
  return withOpening(doc, opening => ({ ...opening, steps }));
}
