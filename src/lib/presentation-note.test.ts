import { describe, expect, test } from 'bun:test';
import type { Presentation } from './presentation-doc';
import { joinNotes, presentationNote } from './presentation-note';

const base: Presentation = {
  presentation_version: 1,
  positions: { principal: { label: 'Outstanding principal' } },
  opening: {
    fields: [{ id: 'loan_amount', label: 'Loan amount', type: 'decimal' }, { id: 'term_years', label: 'Term', type: 'integer' }],
    layout: [{ title: 'Loan', fields: ['loan_amount', 'term_years'] }],
    dates: { end_date: { source: 'date_offset', from: { source: 'opened_on' }, years: { source: 'field', field: 'term_years' } } },
  },
  actions: [{ id: 'solve', kind: 'solve', label: 'Re-solve' }],
};

describe('presentation note', () => {
  test('describes opening changes', () => {
    const after = structuredClone(base);
    after.opening!.fields![0].label = 'Mortgage amount';
    after.opening!.fields!.push({ id: 'extra', label: 'Extra months', type: 'integer' });
    after.opening!.layout![0].fields.push('extra');
    after.opening!.dates!.end_date = { source: 'date_offset', from: { source: 'opened_on' },
      years: { source: 'field', field: 'term_years' }, months: { source: 'field', field: 'extra' } };
    expect(presentationNote(base, after)).toBe(
      'Opening: renamed field Loan amount to Mortgage amount, added field Extra months, changed form sections, changed end_date');
  });
  test('labels, actions and screens', () => {
    const after = structuredClone(base);
    after.positions!.principal.label = 'Principal';
    after.actions![0].label = 'Solve again';
    after.overview = { summary_position: 'principal' };
    expect(presentationNote(base, after)).toBe('Labels: principal; Actions: changed Solve again; Screens: overview');
  });
  test('no change, added and removed documents', () => {
    expect(presentationNote(base, structuredClone(base))).toBe('');
    expect(presentationNote(undefined, base)).toBe('Added presentation document');
    expect(presentationNote(base, undefined)).toBe('Removed presentation document');
  });
  test('joinNotes skips blanks and cuts to 200 characters', () => {
    expect(joinNotes(['Calendars: uk revision 2', '', 'Opening: changed steps'])).toBe('Calendars: uk revision 2; Opening: changed steps');
    const long = joinNotes(['x'.repeat(300)]);
    expect(long.length).toBe(200);
    expect(long.endsWith('…')).toBe(true);
  });
});
