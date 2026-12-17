import { describe, expect, test } from 'bun:test';
import { changedTables, compareDecimal, fromRateTables, rateProblems, shiftDecimal, toRateTables, typedRateDiagnostics, typedTable, unfinishedTableProblem, collapseFieldProblems, sameRateText, withEffectiveDate } from './rate-tables';

const savings = [{ name: 'interest', tiers: { '2027-01-01': [
  { from: '0', to: '10000', rate: '0.01825' }, { from: '10000', to: '1000000', rate: '0.0365' },
] } }];

describe('shiftDecimal', () => {
  test('moves the point without floating error', () => {
    expect(shiftDecimal('0.0365', 2)).toBe('3.65');
    expect(shiftDecimal('3.65', -2)).toBe('0.0365');
    expect(shiftDecimal('0.01825', 2)).toBe('1.825');
    expect(shiftDecimal('4', -2)).toBe('0.04');
    expect(shiftDecimal('0.1', 2)).toBe('10');
    expect(shiftDecimal('-0.5', 2)).toBe('-50');
    expect(shiftDecimal('0', -2)).toBe('0');
    expect(shiftDecimal('007.50', 0)).toBe('7.5');
  });
  test('refuses text that is not a decimal', () => {
    expect(() => shiftDecimal('1e-3', 2)).toThrow();
    expect(() => shiftDecimal('', 2)).toThrow();
  });
});

test('compareDecimal is exact', () => {
  expect(compareDecimal('10000', '1000000')).toBe(-1);
  expect(compareDecimal('2.50', '2.5')).toBe(0);
  expect(compareDecimal('-1', '0')).toBe(-1);
  expect(compareDecimal('0.30000000000000004', '0.3')).toBe(1);
});

test('rates round-trip through percentages', () => {
  const tables = toRateTables(savings);
  expect(tables).toEqual([{ name: 'interest', versions: [{ date: '2027-01-01', tiers: [
    { from: '0', to: '10000', percent: '1.825' }, { from: '10000', to: '1000000', percent: '3.65' },
  ] }] }]);
  expect(fromRateTables(tables)).toEqual(savings);
});

test('versions are kept in date order', () => {
  const tables = toRateTables([{ name: 'r', tiers: { '2028-01-01': [{ from: '0', to: '1', rate: '0.02' }], '2027-01-01': [{ from: '0', to: '1', rate: '0.01' }] } }]);
  expect(tables[0].versions.map(v => v.date)).toEqual(['2027-01-01', '2028-01-01']);
});

test('problems name the table, date and row', () => {
  const tables = toRateTables(savings);
  tables[0].versions[0].tiers[1].to = '5000';
  tables[0].versions[0].tiers[0].percent = 'abc';
  tables[0].versions.push({ date: '2027-01-01', tiers: [] });
  tables[0].versions.push({ date: '2027-02-30', tiers: [{ from: '0', to: '1', percent: '1' }] });
  expect(rateProblems(tables)).toEqual([
    { table: 'interest', date: '2027-01-01', row: 0, field: 'rate', message: 'Enter a number.' },
    { table: 'interest', date: '2027-01-01', row: 1, field: 'to', message: 'The upper bound must be above the lower bound.' },
    { table: 'interest', date: '2027-01-01', message: 'Each effective date can appear once.' },
    { table: 'interest', date: '2027-01-01', message: 'Add at least one tier.' },
    { table: 'interest', date: '2027-02-30', message: 'Use a date like 2027-01-01.' },
  ]);
  expect(rateProblems(toRateTables(savings))).toEqual([]);
});

test('changed tables are named in configuration order', () => {
  const after = fromRateTables(toRateTables(savings)) as typeof savings;
  expect(changedTables(savings, after)).toEqual([]);
  after[0].tiers['2027-01-01'][1].rate = '0.04';
  expect(changedTables(savings, after)).toEqual(['interest']);
});

test('key order alone is not a change', () => {
  const reordered = [{ tiers: { '2027-01-01': [
    { rate: '0.01825', to: '10000', from: '0' }, { rate: '0.0365', to: '1000000', from: '10000' },
  ] }, name: 'interest' }];
  expect(changedTables(savings, reordered)).toEqual([]);
});

test('non-canonical base rates are not changes unless edited', () => {
  const base = [{ name: 'interest', tiers: { '2027-01-01': [{ from: '0', to: '10', rate: '0.050' }] } }];
  const tables = toRateTables(base);
  expect(changedTables(base, fromRateTables(tables))).toEqual([]);
  tables[0].versions[0].tiers[0].percent = '6';
  expect(changedTables(base, fromRateTables(tables))).toEqual(['interest']);
});

test('a numeric rate converts to an exact percentage', () => {
  const base = [{ name: 'r', tiers: { '2027-01-01': [{ from: '0', to: '10', rate: 0.05 }] } }];
  expect(toRateTables(base)[0].versions[0].tiers[0].percent).toBe('5');
  expect(changedTables(base, fromRateTables(toRateTables(base)))).toEqual([]);
});

describe('typedRateDiagnostics', () => {
  const stored = toRateTables([{ name: 'interest', tiers: { '2027-01-01': [{ from: '0', to: '100', rate: '0.01' }] } }] as any);
  test('a typed table with a bad row is reported at its field; a sound or absent one is not', () => {
    const typed = { interest: { ...stored[0], versions: [{ date: '2027-01-01', tiers: [{ from: '0', to: '', percent: 'x' }] }] } };
    expect(typedRateDiagnostics(stored, typed).map(d => d.path)).toEqual([
      '/configuration/rates/0/tiers/2027-01-01/0/to', '/configuration/rates/0/tiers/2027-01-01/0/rate']);
    expect(typedRateDiagnostics(stored, {})).toEqual([]);
    expect(typedRateDiagnostics(stored, { gone: typed.interest })).toEqual([]);
  });
  test('a table named like an object member is not found in the prototype', () => {
    const odd = toRateTables([{ name: 'constructor', tiers: { '2027-01-01': [{ from: '0', to: '100', rate: '0.01' }] } }] as any);
    expect(typedRateDiagnostics(odd, {})).toEqual([]);
    expect(typedTable({}, 'constructor')).toBeUndefined();
  });
});

describe('collapseFieldProblems', () => {
  const empty = [{ from: '', to: '', percent: '' }];
  test('three empty fields of one tier read as one problem', () => {
    const list = rateProblems([{ name: 'interest', versions: [{ date: '2027-01-01', tiers: empty }] }]);
    expect(list).toHaveLength(3);
    expect(collapseFieldProblems(list)).toHaveLength(1);
  });
  test('equal problems of two undated versions, or of two rows, stay separate', () => {
    const versions = [{ date: '', tiers: empty }, { date: '', tiers: empty }];
    const list = rateProblems([{ name: 'interest', versions }]).filter(p => p.field);
    expect(collapseFieldProblems(list)).toHaveLength(2);
    const rows = rateProblems([{ name: 'interest', versions: [{ date: '2027-01-01', tiers: [...empty, ...empty] }] }]);
    expect(collapseFieldProblems(rows).filter(p => p.field)).toHaveLength(2);
  });
});

describe('unfinishedTableProblem', () => {
  const typed = { interest: { name: 'interest', versions: [{ date: '2027-01-01', tiers: [{ from: '0', to: '', percent: '' }] }] } };
  const table = (rate: string) => ({ name: 'interest', tiers: { '2027-01-01': [{ from: '0', to: '1000', rate }] } });
  const gone = 'Finish or clear the unfinished rows in interest first.';
  test('a table that is submitted as it is stays fine', () => {
    expect(unfinishedTableProblem(typed, [table('0.01')], [table('0.01')])).toBeUndefined();
  });
  test('changing a table with unfinished rows is refused, naming it', () => {
    expect(unfinishedTableProblem(typed, [table('0.01')], [table('0.02')])).toBe('Finish or clear the unfinished rows in interest before changing it.');
  });
  test('removing or renaming a table with unfinished rows is refused, naming it', () => {
    expect(unfinishedTableProblem(typed, [table('0.01')], [])).toBe(gone);
    expect(unfinishedTableProblem(typed, [table('0.01')], [{ ...table('0.01'), name: 'renamed' }])).toBe(gone);
    expect(unfinishedTableProblem(typed, [table('0.01')], undefined)).toBe(gone);
  });
  test('other tables may change freely, and nothing typed means nothing to refuse', () => {
    expect(unfinishedTableProblem(typed, [table('0.01'), { name: 'other', tiers: {} }], [table('0.01'), { name: 'other', tiers: { x: [] } }])).toBeUndefined();
    expect(unfinishedTableProblem(undefined, [], [])).toBeUndefined();
    expect(unfinishedTableProblem({}, [], [])).toBeUndefined();
  });
});

test('an open-ended top tier is a problem at that tier\'s upper bound', () => {
  const tables = toRateTables(savings);
  tables[0].versions[0].tiers[1].to = '';
  expect(rateProblems(tables)).toEqual([{ table: 'interest', date: '2027-01-01', row: 1, field: 'to', message: 'Enter a number.' }]);
});

describe('withEffectiveDate', () => {
  const table = { name: 'interest', versions: [
    { date: '2026-01-01', tiers: [{ from: '0', to: '10', percent: '1' }] },
    { date: '2028-01-01', tiers: [{ from: '0', to: '10', percent: '3' }] },
  ] };
  test('a new date starts as a copy of the nearest earlier date and is kept in date order', () => {
    const added = withEffectiveDate(table, ' 2027-01-01 ');
    expect(added).toEqual({ table: { name: 'interest', versions: [
      table.versions[0], { date: '2027-01-01', tiers: [{ from: '0', to: '10', percent: '1' }] }, table.versions[1],
    ] } });
    expect('table' in added && added.table.versions[1].tiers[0]).not.toBe(table.versions[0].tiers[0]);
  });
  test('with no earlier date it copies the first, and with no dates it starts one open tier', () => {
    expect(withEffectiveDate(table, '2025-06-01')).toMatchObject({ table: { versions: [{ date: '2025-06-01', tiers: [{ percent: '1' }] }, {}, {}] } });
    expect(withEffectiveDate({ name: 'r', versions: [] }, '2027-01-01')).toEqual({ table: { name: 'r', versions: [
      { date: '2027-01-01', tiers: [{ from: '0', to: '', percent: '' }] }] } });
  });
  test('a date that is not real, or is already there, is refused', () => {
    expect(withEffectiveDate(table, '2027-02-30')).toEqual({ problem: 'Use a date like 2027-01-01.' });
    expect(withEffectiveDate(table, '2028-01-01')).toEqual({ problem: 'That effective date already exists.' });
  });
});

test('a rate written with trailing zeros is the same as the value shown', () => {
  expect(sameRateText('4.5', '4.50')).toBe(true);
  expect(sameRateText('4.5', '4.5')).toBe(true);
  expect(sameRateText('4.6', '4.50')).toBe(false);
  expect(sameRateText('', '0')).toBe(false);
  expect(sameRateText(undefined, '4.5')).toBe(false);
  expect(sameRateText('abc', 'abc')).toBe(true);
});
