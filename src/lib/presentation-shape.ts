/**
 * The nested shapes the structured sections of the Studio dereference: a list where rows are expected, an object where
 * a row is read. The engine checks meaning when it describes a draft; it does not stop a null row from reaching a section
 * that reads `row.id`, so the JSON pane checks the shape before it writes a document into the draft.
 */
type Path = string;
const isObject = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);
const at = (path: Path, key: string) => path ? path + '.' + key : key;

const object = (value: unknown, path: Path): string | undefined => isObject(value) ? undefined : path + ' must be an object.';
const list = (value: unknown, path: Path): string | undefined => Array.isArray(value) ? undefined : path + ' must be a list.';
/** An object whose values are objects (labels by name). */
const map = (value: unknown, path: Path): string | undefined => {
  const problem = object(value, path);
  if (problem) return problem;
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) { const bad = object(entry, at(path, key)); if (bad) return bad; }
};
/** A list of objects; `entry` checks what each object holds, and its problems say which entry they are in. */
const rows = (value: unknown, path: Path, entry: (row: Record<string, unknown>) => string | undefined = () => undefined): string | undefined => {
  const problem = list(value, path);
  if (problem) return problem;
  const items = value as unknown[];
  for (let index = 0; index < items.length; index += 1) {
    const row = items[index];
    if (!isObject(row)) return `${path}: entry ${index + 1} must be an object.`;
    const bad = entry(row);
    if (bad) return `${path}: entry ${index + 1}: ${bad}`;
  }
};
/** Checks the keys of `parent` that are present. */
const keys = (parent: Record<string, unknown>, path: Path, checks: Record<string, (value: unknown, path: Path) => string | undefined>): string | undefined => {
  for (const [key, check] of Object.entries(checks)) {
    if (!(key in parent) || parent[key] === undefined) continue;
    const bad = check(parent[key], at(path, key));
    if (bad) return bad;
  }
};
// Inside a row the path is relative to the row, so a problem reads "entry 1: options entry 1 must be an object."
const rowKeys = (row: Record<string, unknown>, checks: Record<string, (value: unknown, path: Path) => string | undefined>) =>
  keys(row, '', checks);

export function presentationShapeProblem(document: Record<string, unknown>): string | undefined {
  return keys(document, '', {
    account_type: object, positions: map, properties: map, dates: map, transaction_types: map,
    opening: (value, path) => object(value, path) ?? keys(value as Record<string, unknown>, path, {
      modes: list,
      currency: object,
      fields: (v, p) => rows(v, p, row => rowKeys(row, { options: (o, q) => rows(o, q) })),
      layout: (v, p) => {
        const bad = rows(v, p);
        if (bad) return bad;
        const index = (v as Record<string, unknown>[]).findIndex(group => !Array.isArray(group.fields));
        return index >= 0 ? `${p}: entry ${index + 1} needs a list of fields.` : undefined;
      },
      properties: map, dates: map, extensions: map,
      opening_transaction: object,
      steps: (v, p) => rows(v, p, row => rowKeys(row, {
        fixed: (f, q) => rows(f, q),
        change: (c, q) => object(c, q) ?? keys(c as Record<string, unknown>, q, { tiers: (t, r) => rows(t, r) }),
      })),
      calendars: (v, p) => object(v, p) ?? keys(v as Record<string, unknown>, p, { default: list }),
    }),
    overview: (value, path) => object(value, path) ?? keys(value as Record<string, unknown>, path, {
      featured_positions: list, summary_instalment: object,
      chart: (c, p) => object(c, p) ?? keys(c as Record<string, unknown>, p, { series: (s, q) => rows(s, q) }),
    }),
    actions: (value, path) => rows(value, path, row => rowKeys(row, { inputs: map })),
    ledger: (value, path) => object(value, path) ?? keys(value as Record<string, unknown>, path, {
      columns: list,
      default_filters: (f, p) => object(f, p) ?? keys(f as Record<string, unknown>, p, { origins: list }),
    }),
    schedule: (value, path) => object(value, path) ?? keys(value as Record<string, unknown>, path, { columns: list }),
  });
}
