import type { components } from '../api/schema';

type S = components['schemas'];
export type Presentation = S['AccountTypePresentation'];
export type Opening = S['PresentationOpening'];
export type Field = S['PresentationField'];
export type Source = S['PresentationSource'];
export type Step = S['OpeningStep'];
export type Group = S['FieldGroup'];
export type Label = S['Label'];
export type TransactionLabel = S['TransactionLabel'];
export type Action = S['PresentationAction'];

export interface EngineNames {
  name: string;
  positions: string[];
  properties: string[];
  dates: string[];
  transactionTypes: string[];
  externalTypes: string[];
  calendars: string[];
  modes: S['AccountMode'][];
  instalments: boolean;
}

/** The units a label can carry. */
export const UNITS: NonNullable<Label['unit']>[] = ['currency', 'rate', 'percent', 'number', 'years', 'months', 'days'];

export const emptyDocument: Presentation = { presentation_version: 1 };

export function engineNamesOf(descriptor: S['AccountTypeDescriptor'], display: S['AccountTypeDisplay']): EngineNames {
  return {
    name: descriptor.name,
    positions: descriptor.positions,
    properties: descriptor.properties,
    dates: descriptor.dates,
    // The descriptor lists only types posted from outside; labels cover every type.
    transactionTypes: display.transaction_types.map(t => t.name),
    externalTypes: display.transaction_types.filter(t => t.external).map(t => t.name),
    calendars: descriptor.calendars,
    modes: descriptor.modes,
    instalments: descriptor.capabilities.instalments,
  };
}

export function jsonPointer(...parts: (string | number)[]): string {
  return parts.map(p => '/' + String(p).replace(/~/g, '~0').replace(/\//g, '~1')).join('');
}

type Json = Record<string, unknown>;
const isObject = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);
const isEmptyObject = (v: unknown) => isObject(v) && Object.keys(v).length === 0;

const list = (v: unknown): unknown[] => Array.isArray(v) ? v : [];
const texts = (v: unknown[]) => [...new Set(v.filter((x): x is string => typeof x === 'string' && x !== ''))];
const members = (v: unknown, key: string) => list(v).map(item => isObject(item) ? item[key] : undefined);

/**
 * The names of a draft, as the engine would describe them, for while it cannot.
 * The external-type rule copies `is_external` in engine/src/accounts.rs.
 */
export function draftNames(configuration: Record<string, unknown>): EngineNames {
  const instalment = isObject(configuration.instalment) ? configuration.instalment : undefined;
  const generated = new Set([
    ...members(configuration.scheduled_transactions, 'transaction_type'),
    ...members(configuration.triggered_transactions, 'generated'),
    instalment?.transaction_type,
  ]);
  const types = list(configuration.transaction_types).filter(isObject);
  return {
    name: typeof configuration.name === 'string' ? configuration.name : '',
    positions: texts(list(configuration.positions)),
    properties: texts(list(configuration.properties)),
    dates: texts(list(configuration.dates)),
    transactionTypes: texts(types.map(t => t.name)),
    externalTypes: texts(types.filter(t => !t.internal && !generated.has(t.name)).map(t => t.name)),
    calendars: texts(members(configuration.calendars, 'name')).sort(),
    modes: ['live', 'forecast'],
    instalments: Boolean(instalment),
  };
}

// Drops '' and undefined everywhere; a fixed source keeps its value.
function strip(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(strip);
  if (!isObject(value)) return value;
  const keepValue = value.source === 'fixed';
  const out: Json = {};
  for (const [k, v] of Object.entries(value)) {
    if (v === undefined) continue;
    if (v === '' && !(keepValue && k === 'value')) continue;
    out[k] = strip(v);
  }
  return out;
}

function dropEmptyEntries(map: unknown): Json | undefined {
  if (!isObject(map)) return undefined;
  const out: Json = {};
  for (const [k, v] of Object.entries(map)) if (!isEmptyObject(v)) out[k] = v;
  return Object.keys(out).length ? out : undefined;
}

export function prune(document: Presentation): Presentation {
  const doc = strip(document) as Json;
  for (const key of ['positions', 'properties', 'dates', 'transaction_types']) {
    const next = dropEmptyEntries(doc[key]);
    if (next) doc[key] = next; else delete doc[key];
  }
  for (const key of ['account_type', 'overview', 'ledger', 'schedule']) {
    if (isEmptyObject(doc[key])) delete doc[key];
  }
  const opening = doc.opening;
  if (isObject(opening)) {
    for (const key of ['fields', 'layout', 'steps']) {
      if (Array.isArray(opening[key]) && (opening[key] as unknown[]).length === 0) delete opening[key];
    }
    for (const key of ['properties', 'dates', 'currency']) {
      if (isEmptyObject(opening[key])) delete opening[key];
    }
  }
  return doc as Presentation;
}

export function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a) || Array.isArray(b)) {
    return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((x, i) => same(x, b[i]));
  }
  if (!isObject(a) || !isObject(b)) return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every(k => k in b && same(a[k], b[k]));
}

/** A document from before charts had lines and areas keeps `overview.chart.series`. The engine
 * upgrades a stored one the same way (`upgraded_presentation`): each series item becomes a line over
 * its position, labelled as it was or by the position, the first of a repeated id kept, on a shared
 * scale. A chart left with no line is dropped. */
/** A position is always an amount in the account's currency. A unit saved on one, when a position could carry
 * one, is dropped as the engine drops it; a document without any is returned as it is. */
function withoutPositionUnits(document: Presentation): Presentation {
  const positions = document.positions as Record<string, Record<string, unknown>> | undefined;
  if (!positions || !Object.values(positions).some(label => label && typeof label === 'object' && 'unit' in label)) return document;
  return { ...document, positions: Object.fromEntries(Object.entries(positions).map(([name, label]) => {
    if (!label || typeof label !== 'object') return [name, label];
    const { unit: _dropped, ...rest } = label;
    return [name, rest];
  })) as Presentation['positions'] };
}

export function upgradedPresentation(stored: Presentation): Presentation {
  const document = withoutPositionUnits(stored);
  const overview = document.overview as Record<string, unknown> | undefined;
  const chart = overview?.chart as Record<string, unknown> | undefined;
  if (!overview || !chart || !Array.isArray(chart.series)) return document;
  // A chart that also has current fields is not an old one: it is left for validation to report.
  if (['areas', 'lines', 'future', 'limit', 'scales'].some(key => key in chart)) return document;
  const lines: { id: string; label: string; positions: string[] }[] = [];
  for (const item of chart.series as unknown[]) {
    const { position, label } = (item ?? {}) as { position?: unknown; label?: unknown };
    if (typeof position !== 'string' || lines.some(line => line.id === position)) continue;
    lines.push({ id: position, label: typeof label === 'string' ? label : position, positions: [position] });
  }
  const { chart: _old, ...rest } = overview;
  const next = lines.length ? { ...rest, chart: { lines, scales: 'shared' } } : rest;
  return { ...document, overview: next as Presentation['overview'] };
}
