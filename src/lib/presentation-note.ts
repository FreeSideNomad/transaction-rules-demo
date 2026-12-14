import { NOTE_LIMIT } from './calendar-bindings';
import { same, type Field, type Opening, type Presentation } from './presentation-doc';

type Rec = Record<string, unknown>;
const isEmpty = (v: unknown) => v === undefined || (Array.isArray(v) && v.length === 0)
  || (typeof v === 'object' && v !== null && !Array.isArray(v) && Object.keys(v).length === 0);
// A missing value and an empty one are equal.
const differs = (a: unknown, b: unknown) => !(isEmpty(a) && isEmpty(b)) && !same(a, b);

function changedKeys(a: Rec | undefined, b: Rec | undefined): string[] {
  const keys = [...Object.keys(a ?? {}), ...Object.keys(b ?? {}).filter(k => !(k in (a ?? {})))];
  return keys.filter(k => differs(a?.[k], b?.[k]));
}

function fieldPhrases(before: Field[], after: Field[]): string[] {
  const beforeIds = new Set(before.map(f => f.id));
  const afterIds = new Set(after.map(f => f.id));
  const renamedIds = new Map<string, Field>(); // after id -> before field, for an id change
  after.forEach((f, i) => {
    const old = before[i];
    if (!beforeIds.has(f.id) && old && !afterIds.has(old.id)) renamedIds.set(f.id, old);
  });
  const changed: string[] = [];
  const added: string[] = [];
  for (const f of after) {
    const old = before.find(b => b.id === f.id) ?? renamedIds.get(f.id);
    if (!old) added.push(`added field ${f.label}`);
    else if (differs(old, f)) {
      changed.push(old.id === f.id && old.label !== f.label && same({ ...old, label: '' }, { ...f, label: '' })
        ? `renamed field ${old.label} to ${f.label}` : `changed field ${f.label}`);
    }
  }
  const matched = new Set([...renamedIds.values()].map(f => f.id));
  const removed = before.filter(b => !afterIds.has(b.id) && !matched.has(b.id)).map(b => `removed field ${b.label}`);
  return [...changed, ...added, ...removed];
}

function openingPhrases(a: Opening = {}, b: Opening = {}): string[] {
  const out = fieldPhrases(a.fields ?? [], b.fields ?? []);
  if (differs(a.modes, b.modes)) out.push('changed modes');
  if (differs(a.currency, b.currency)) out.push('changed currency');
  if (differs(a.opened_on_default, b.opened_on_default)) out.push('changed opening date default');
  if (differs(a.layout, b.layout)) out.push('changed form sections');
  for (const k of changedKeys(a.properties, b.properties)) out.push(`changed ${k}`);
  for (const k of changedKeys(a.dates, b.dates)) out.push(`changed ${k}`);
  if (differs(a.opening_transaction, b.opening_transaction)) out.push('changed opening transaction');
  if (differs(a.steps, b.steps)) out.push('changed steps');
  if (differs(a.calendars, b.calendars)) out.push('changed default calendars');
  return out;
}

function labelPhrases(a: Presentation, b: Presentation): string[] {
  const out: string[] = [];
  if (differs(a.account_type, b.account_type)) out.push('account type');
  for (const key of ['positions', 'properties', 'dates', 'transaction_types'] as const) {
    out.push(...changedKeys(a[key] as Rec | undefined, b[key] as Rec | undefined));
  }
  return out;
}

function actionPhrases(a: Presentation, b: Presentation): string[] {
  const before = a.actions ?? [];
  const after = b.actions ?? [];
  const name = (x: { id: string; label?: string }) => x.label || x.id;
  const out: string[] = [];
  for (const x of after) if (!before.some(o => o.id === x.id)) out.push(`added ${name(x)}`);
  for (const o of before) if (!after.some(x => x.id === o.id)) out.push(`removed ${name(o)}`);
  for (const x of after) {
    const o = before.find(o => o.id === x.id);
    if (o && differs(o, x)) out.push(`changed ${name(x)}`);
  }
  const common = (list: typeof before, other: typeof before) => list.filter(x => other.some(y => y.id === x.id)).map(x => x.id);
  if (!same(common(before, after), common(after, before))) out.push('reordered');
  return out;
}

export function presentationNote(before: Presentation | undefined, after: Presentation | undefined): string {
  if (!before && !after) return '';
  if (!before) return 'Added presentation document';
  if (!after) return 'Removed presentation document';
  const screens = (['overview', 'ledger', 'schedule'] as const).filter(k => differs(before[k], after[k]));
  const sections: [string, string[]][] = [
    ['Opening', openingPhrases(before.opening, after.opening)],
    ['Labels', labelPhrases(before, after)],
    ['Actions', actionPhrases(before, after)],
    ['Screens', screens],
  ];
  return sections.filter(([, p]) => p.length).map(([n, p]) => `${n}: ${p.join(', ')}`).join('; ');
}

export function joinNotes(parts: string[]): string {
  const text = parts.filter(Boolean).join('; ');
  return text.length > NOTE_LIMIT ? text.slice(0, NOTE_LIMIT - 1) + '…' : text;
}
