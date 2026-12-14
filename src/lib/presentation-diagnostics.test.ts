import { describe, expect, test } from 'bun:test';
import { diagnosticsAt, locate, otherDiagnostics, presentationDiagnostics, splitDiagnostics } from './presentation-diagnostics';

const doc = { presentation_version: 1 as const,
  opening: { fields: [{ id: 'a', label: 'Amount', type: 'decimal' as const }, { id: 't', label: 'Term', type: 'integer' as const }],
    layout: [{ title: 'Loan', fields: ['a'] }] },
  actions: [{ id: 'solve', kind: 'solve' as const, label: 'Re-solve instalments' }, { id: 'x', kind: 'forecast' as const }] };

describe('presentation diagnostics', () => {
  test('splits presentation diagnostics from the others', () => {
    const list = [{ path: '/presentation/opening', code: 'c', message: 'a' }, { path: '/presentation', code: 'c', message: 'b' },
      { path: '/presentationx', code: 'c', message: 'c' }, { path: '/name', code: 'c', message: 'd' }];
    expect(presentationDiagnostics(list).map(d => d.path)).toEqual(['/opening', '']);
    expect(otherDiagnostics(list).map(d => d.path)).toEqual(['/presentationx', '/name']);
  });

  test('keeps presentation paths and strips the prefix', () => {
    expect(presentationDiagnostics([
      { path: '/presentation/opening/fields/1/max', code: 'invalid_value', message: 'm' },
      { path: '/configuration/name', code: 'x', message: 'n' },
      { path: '/presentation', code: 'y', message: 'o' },
    ])).toEqual([
      { path: '/opening/fields/1/max', code: 'invalid_value', message: 'm' },
      { path: '', code: 'y', message: 'o' },
    ]);
  });
  test('locate reads pointers', () => {
    expect(locate('/opening/fields/1/max', doc)).toBe('Opening › field Term › max');
    expect(locate('/opening/dates/end_date/months/field', doc)).toBe('Opening › date end_date › months › field');
    expect(locate('/opening/properties/advance', doc)).toBe('Opening › property advance');
    expect(locate('/opening/layout/0/fields/2', doc)).toBe('Opening › section Loan › fields › 2');
    expect(locate('/actions/0/label', doc)).toBe('Actions › Re-solve instalments › label');
    expect(locate('/actions/1', doc)).toBe('Actions › x');
    expect(locate('/positions/principal', doc)).toBe('Labels › position principal');
    expect(locate('/schedule/columns/0', doc)).toBe('Schedule › columns › 0');
    expect(locate('', doc)).toBe('Presentation document');
  });
  test('diagnosticsAt matches exactly or deep', () => {
    const list = [{ path: '/opening/dates/end_date', code: 'a', message: 'A' }, { path: '/opening/dates/end_date/years/field', code: 'b', message: 'B' }];
    expect(diagnosticsAt(list, '/opening/dates/end_date').map(d => d.code)).toEqual(['a']);
    expect(diagnosticsAt(list, '/opening/dates/end_date', true).map(d => d.code)).toEqual(['a', 'b']);
  });

  test('a presentation_invalid failure is all presentation, with or without the prefix', () => {
    const list = [{ path: '/opening/fields/2', code: 'c', message: 'a' }, { path: '/presentation/opening', code: 'c', message: 'b' },
      { path: '/presentation', code: 'c', message: 'c' }];
    const split = splitDiagnostics('presentation_invalid', list);
    expect(split.presentation.map(d => d.path)).toEqual(['/opening/fields/2', '/opening', '']);
    expect(split.other).toEqual([]);
  });

  test('other failures use the prefix rule', () => {
    const split = splitDiagnostics('invalid_configuration', [{ path: '/presentation/opening', code: 'c', message: 'a' }, { path: '/name', code: 'c', message: 'b' }]);
    expect(split.presentation.map(d => d.path)).toEqual(['/opening']);
    expect(split.other.map(d => d.path)).toEqual(['/name']);
  });

  test('configuration diagnostics get their own bucket', () => {
    const split = splitDiagnostics(undefined, [{ path: '/configuration/positions/1', code: 'c', message: 'a' },
      { path: '/presentation/x', code: 'c', message: 'b' }, { path: '', code: 'c', message: 'c' }]);
    expect(split.configuration.map(d => d.path)).toEqual(['/configuration/positions/1']);
    expect(split.presentation.map(d => d.path)).toEqual(['/x']);
    expect(split.other.map(d => d.path)).toEqual(['']);
  });
});
