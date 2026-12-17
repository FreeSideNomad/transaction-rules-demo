// Editable percentage model for engine rate tables. Rates are decimal strings
// and are never converted through JavaScript numbers.
export type TierRow = { from: string; to: string; percent: string };
export type RateVersion = { date: string; tiers: TierRow[] };
export type RateTable = { name: string; versions: RateVersion[] };
export type RateProblem = { table: string; date?: string; row?: number; field?: 'from' | 'to' | 'rate'; message: string };

const DECIMAL = /^-?\d+(\.\d+)?$/;

function isDecimal(text: unknown): text is string {
  return typeof text === 'string' && DECIMAL.test(text);
}

function normalise(negative: boolean, integer: string, fraction: string): string {
  const int = integer.replace(/^0+/, '') || '0';
  const frac = fraction.replace(/0+$/, '');
  if (int === '0' && frac === '') return '0';
  return `${negative ? '-' : ''}${int}${frac ? `.${frac}` : ''}`;
}

export function shiftDecimal(text: string, places: number): string {
  if (!isDecimal(text)) throw new Error(`Not a decimal: ${JSON.stringify(text)}`);
  const negative = text.startsWith('-');
  const [integer, fraction = ''] = (negative ? text.slice(1) : text).split('.');
  let digits = integer + fraction;
  let point = integer.length + places;
  if (point < 0) {
    digits = '0'.repeat(-point) + digits;
    point = 0;
  } else if (point > digits.length) {
    digits += '0'.repeat(point - digits.length);
  }
  return normalise(negative, digits.slice(0, point), digits.slice(point));
}

export function compareDecimal(a: string, b: string): -1 | 0 | 1 {
  if (!isDecimal(a) || !isDecimal(b)) throw new Error('Not a decimal');
  const parse = (t: string) => {
    const negative = t.startsWith('-');
    const [i, f = ''] = (negative ? t.slice(1) : t).split('.');
    return { negative, i: i.replace(/^0+/, ''), f: f.replace(/0+$/, '') };
  };
  const x = parse(a);
  const y = parse(b);
  const zero = (v: { i: string; f: string }) => v.i === '' && v.f === '';
  const sx = zero(x) ? 0 : x.negative ? -1 : 1;
  const sy = zero(y) ? 0 : y.negative ? -1 : 1;
  if (sx !== sy) return sx < sy ? -1 : 1;
  if (sx === 0) return 0;
  const len = Math.max(x.i.length, y.i.length);
  const flen = Math.max(x.f.length, y.f.length);
  const kx = x.i.padStart(len, '0') + x.f.padEnd(flen, '0');
  const ky = y.i.padStart(len, '0') + y.f.padEnd(flen, '0');
  if (kx === ky) return 0;
  const magnitude = kx < ky ? -1 : 1;
  return (sx < 0 ? -magnitude : magnitude) as -1 | 1;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// A JS number such as 0.05 stringifies to its shortest decimal text; exponent forms stay as-is.
function percentOf(rate: unknown): string {
  const text = typeof rate === 'number' ? String(rate) : rate;
  return isDecimal(text) ? shiftDecimal(text, 2) : String(rate ?? '');
}

export function toRateTables(rates: unknown): RateTable[] {
  if (!Array.isArray(rates)) return [];
  const tables: RateTable[] = [];
  for (const entry of rates) {
    if (!isRecord(entry)) continue;
    const tiers = isRecord(entry.tiers) ? entry.tiers : {};
    const versions: RateVersion[] = Object.keys(tiers)
      .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
      .map(date => {
        const rows = Array.isArray(tiers[date]) ? (tiers[date] as unknown[]) : [];
        return {
          date,
          tiers: rows.filter(isRecord).map(row => ({
            from: String(row.from ?? ''),
            to: String(row.to ?? ''),
            percent: percentOf(row.rate),
          })),
        };
      });
    tables.push({ name: String(entry.name ?? ''), versions });
  }
  return tables;
}

export function fromRateTables(tables: RateTable[]): unknown[] {
  return tables.map(table => {
    const tiers: Record<string, unknown[]> = {};
    for (const version of table.versions) {
      tiers[version.date] = version.tiers.map(row => ({
        from: row.from,
        to: row.to,
        rate: shiftDecimal(row.percent, -2),
      }));
    }
    return { name: table.name, tiers };
  });
}

export function isRealDate(date: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const parsed = new Date(`${date}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === date;
}

export function rateProblems(tables: RateTable[]): RateProblem[] {
  const problems: RateProblem[] = [];
  for (const table of tables) {
    const seen = new Set<string>();
    for (const version of table.versions) {
      const at = { table: table.name, date: version.date };
      version.tiers.forEach((row, index) => {
        if (!isDecimal(row.from) || !isDecimal(row.to) || !isDecimal(row.percent)) {
          for (const [field, text] of [['from', row.from], ['to', row.to], ['rate', row.percent]] as const) {
            if (!isDecimal(text)) problems.push({ ...at, row: index, field, message: 'Enter a number.' });
          }
        } else if (compareDecimal(row.to, row.from) <= 0) {
          problems.push({ ...at, row: index, field: 'to', message: 'The upper bound must be above the lower bound.' });
        }
      });
      if (seen.has(version.date)) problems.push({ ...at, message: 'Each effective date can appear once.' });
      seen.add(version.date);
      if (version.tiers.length === 0) problems.push({ ...at, message: 'Add at least one tier.' });
      if (!isRealDate(version.date)) problems.push({ ...at, message: 'Use a date like 2027-01-01.' });
    }
  }
  return problems;
}

// Stable text for comparison: object keys sorted, so key order never reads as a change.
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (isRecord(value)) {
    return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${canonical(value[key])}`).join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

// Both sides go through the model so non-canonical spellings ("0.050", 0.05) compare equal.
function normalised(rates: unknown): unknown {
  try {
    return fromRateTables(toRateTables(rates));
  } catch {
    return rates;
  }
}

export function changedTables(before: unknown, after: unknown): string[] {
  const byName = new Map<string, string>();
  const baseline = normalised(before);
  if (Array.isArray(baseline)) {
    for (const entry of baseline) if (isRecord(entry)) byName.set(String(entry.name), canonical(entry));
  }
  const changed: string[] = [];
  const edited = normalised(after);
  if (Array.isArray(edited)) {
    for (const entry of edited) {
      if (!isRecord(entry)) continue;
      const name = String(entry.name);
      if (byName.get(name) !== canonical(entry)) changed.push(name);
    }
  }
  return changed;
}

/** Whether `value` has the shape of a rate table, so a stored one cannot make an editor throw. */
export function isRateTable(value: unknown): value is RateTable {
  const t = value as RateTable | null;
  const text = (x: unknown) => typeof x === 'string';
  return !!t && typeof t === 'object' && text(t.name) && Array.isArray(t.versions) && t.versions.every(v =>
    !!v && text(v.date) && Array.isArray(v.tiers) && v.tiers.every(r => !!r && text(r.from) && text(r.to) && text(r.percent)));
}

/** Own entries only: a table named `constructor` or `toString` must not find an inherited member. */
export const typedTable = (typed: Record<string, RateTable>, name: string): RateTable | undefined =>
  Object.hasOwn(typed, name) ? typed[name] : undefined;

/**
 * Problems in tables the user has typed but that are not sound enough to write into the configuration yet.
 * The engine has not seen those rows, so these are the only place they are counted. `typed` is keyed by table name;
 * pointers follow the table's position in the configuration.
 */
export function typedRateDiagnostics(stored: RateTable[], typed: Record<string, RateTable>): { path: string; code: string; message: string }[] {
  return stored.flatMap((table, index) => {
    const shown = typedTable(typed, table.name);
    if (!shown) return [];
    return rateProblems([shown]).map(problem => ({
      path: `/configuration/rates/${index}/tiers/${problem.date ?? ''}${problem.row !== undefined ? '/' + problem.row : ''}${problem.field ? '/' + problem.field : ''}`,
      code: 'rate_invalid',
      message: [problem.date, problem.row !== undefined ? 'tier ' + (problem.row + 1) : undefined, problem.message].filter(Boolean).join(', '),
    }));
  });
}

/** One message per row: the several empty fields of one tier are listed once, as before fields were reported separately.
 *  Only neighbouring field problems of one row and message merge, so equal problems of different versions or rows stay apart. */
const FIELD_ORDER = { from: 0, to: 1, rate: 2 } as const;
export function collapseFieldProblems(problems: RateProblem[]): RateProblem[] {
  return problems.filter((p, i) => {
    const before = problems[i - 1];
    // Fields of one row come in the order from, to, rate; a field that does not follow the last starts another row or version.
    return !(p.field && before?.field && FIELD_ORDER[p.field] > FIELD_ORDER[before.field] && before.table === p.table && before.date === p.date && before.row === p.row && before.message === p.message);
  });
}

/**
 * Typed rows not yet sound live beside the configuration, by table name, and the Rates section shows them over the stored table.
 * Replacing the rates would hide them (a removed or renamed table) or be undone when they are finished (a changed one),
 * so a table with typed rows must come back as it is.
 */
export function unfinishedTableProblem(typed: Record<string, RateTable> | undefined, current: unknown, next: unknown): string | undefined {
  const find = (rates: unknown, name: string) => toRateTables(rates).find(table => table.name === name);
  for (const name of Object.keys(typed ?? {})) {
    const after = find(next, name);
    if (!after) return `Finish or clear the unfinished rows in ${name} first.`;
    if (JSON.stringify(after) !== JSON.stringify(find(current, name))) return `Finish or clear the unfinished rows in ${name} before changing it.`;
  }
  return undefined;
}

/** The table with a new effective date, which starts as a copy of the nearest earlier date (or the first); or the problem with the date. */
export function withEffectiveDate(table: RateTable, input: string): { table: RateTable } | { problem: string } {
  const date = input.trim();
  if (!isRealDate(date)) return { problem: 'Use a date like 2027-01-01.' };
  if (table.versions.some(v => v.date === date)) return { problem: 'That effective date already exists.' };
  // The nearest earlier date is the natural starting point; with none earlier, the first date.
  const dated = table.versions.filter(v => isRealDate(v.date));
  const earlier = dated.filter(v => v.date < date).reduce<RateVersion | undefined>((best, v) => !best || v.date > best.date ? v : best, undefined);
  const from = earlier ?? dated.reduce<RateVersion | undefined>((best, v) => !best || v.date < best.date ? v : best, undefined);
  const tiers = from ? from.tiers.map(row => ({ ...row })) : [{ from: '0', to: '', percent: '' }];
  return { table: { ...table, versions: [...table.versions, { date, tiers }].sort((a, b) => a.date.localeCompare(b.date)) } };
}

/** Whether a shown value is the value written: the shown one is re-derived from the stored number, so "2.50" shows as "2.5". */
export function sameRateText(shown: string | undefined, wanted: string): boolean {
  return shown === wanted
    || (shown !== undefined && shown.trim() !== '' && wanted !== '' && Number.isFinite(Number(wanted)) && Number(shown) === Number(wanted));
}
