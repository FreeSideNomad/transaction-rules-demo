import { describe, expect, test } from 'bun:test';
import type { AccountTypeDisplay } from '../account-api';
import { describeField, describeRecipe, describeSource, type Opening, type SummaryContext } from './recipe-summary';

const mortgage: Opening = {
  modes: ['forecast'], currency_default: 'USD',
  fields: [
    { id: 'loan_amount', label: 'Loan amount', type: 'decimal', unit: 'currency', required: true, min: '1', help: 'x', modes: ['forecast'] },
    { id: 'term_years', label: 'Term', type: 'integer', unit: 'years', default: '30', min: '1', max: '40', modes: ['forecast'] },
  ],
  layout: [{ title: 'Loan', fields: ['loan_amount', 'term_years'] }],
  properties: { advance: { source: 'field', field: 'loan_amount' }, payment: { source: 'fixed', value: '0' } },
  dates: { end_date: { source: 'date_offset', from: { source: 'opened_on' }, years: { source: 'field', field: 'term_years' } } },
  steps: [{ kind: 'solve', from: { source: 'opened_on' }, adjust_final: true }],
  calendars: { available: [], default: [] },
};
const context: SummaryContext = {
  currency: 'USD',
  fieldLabel: id => mortgage.fields.find(f => f.id === id)?.label ?? id,
  transactionLabel: name => ({ deposit: 'Deposit' } as Record<string, string>)[name] ?? name,
};

describe('recipe summary', () => {
  test('fields read with unit, required, range and default', () => {
    expect(describeField(mortgage.fields[0], 'USD')).toBe('Loan amount (USD, required, at least 1)');
    expect(describeField(mortgage.fields[1], 'USD')).toBe('Term (years, 1–40, default 30)');
    expect(describeField({ id: 'p', label: 'Margin', type: 'decimal', unit: 'percent', max: '5', fixed: '1', modes: [] }, 'USD'))
      .toBe('Margin (%, at most 5, fixed at 1)');
    expect(describeField({ id: 'c', label: 'Kind', type: 'choice', options: [{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }], modes: [] }, 'USD'))
      .toBe('Kind (one of A, B)');
    expect(describeField({ id: 'd', label: 'Start', type: 'date', modes: [] }, 'USD')).toBe('Start (date)');
    expect(describeField({ id: 'n', label: 'Count', type: 'integer', unit: 'number', modes: [] }, 'USD')).toBe('Count');
  });

  test('sources read as expressions', () => {
    expect(describeSource({ source: 'opened_on' }, context)).toBe('opening date');
    expect(describeSource({ source: 'percent', of: { source: 'field', field: 'term_years' } }, context)).toBe('Term ÷ 100');
    expect(describeSource({ source: 'date_offset', from: { source: 'opened_on' }, years: { source: 'fixed', value: '2' },
      months: { source: 'field', field: 'term_years' } }, context)).toBe('opening date + 2 years + Term months');
  });

  test('the mortgage recipe reads as sentences', () => {
    expect(describeRecipe(mortgage, context)).toEqual({
      offers: 'Offers: Forecast. Currency: USD (default).',
      asks: ['Loan amount (USD, required, at least 1)', 'Term (years, 1–40, default 30)'],
      sets: ['advance = Loan amount', 'payment = 0', 'end_date = opening date + Term years'],
      transaction: undefined,
      then: ['solves instalments from opening date, adjusting the final instalment'],
      sections: ['Loan (Loan amount, Term)'],
    });
  });

  test('fixed instalments and override steps read in the then list', () => {
    const summary = describeRecipe({ ...mortgage, steps: [
      { kind: 'solve', from: { source: 'opened_on' }, adjust_final: false, fixed: [
        { at: 'last', amount: { source: 'field', field: 'loan_amount' } },
        { at: 'first', count: { source: 'field', field: 'term_years' }, amount: { source: 'fixed', value: '200' } },
        { at: 'last', count: { source: 'fixed', value: '3' }, amount: { source: 'fixed', value: '5' } },
        { at: 'first', amount: { source: 'fixed', value: '6' } },
        { at: 'last', count: { source: 'fixed', value: '1' }, amount: { source: 'fixed', value: '7' } },
      ] },
      { kind: 'override', id: 'neg-drawn', from: { source: 'opened_on' },
        change: { type: 'suppress', kind: 'Trigger', name: 'x' } },
      { kind: 'override', id: 'ranged', from: { source: 'opened_on' }, to: { source: 'field', field: 'term_years' },
        change: { type: 'suppress', kind: 'Trigger', name: 'x' } },
    ] }, context);
    expect(summary.then).toEqual([
      'solves instalments from opening date, fixing the last instalment at Loan amount, fixing the first Term instalments at 200, fixing the last 3 instalments at 5, fixing the first instalment at 6, fixing the last instalment at 7',
      'adds override neg-drawn from opening date',
      'adds override ranged from opening date until Term',
    ]);
  });

  test('opening transaction, fixed currency, advance step and default date', () => {
    const savings: Opening = { ...mortgage, modes: ['live', 'forecast'], currency_fixed: 'EUR', opened_on_default: 'today',
      opening_transaction: { transaction_type: 'deposit', amount: { source: 'field', field: 'loan_amount' } },
      steps: [{ kind: 'advance', to: { source: 'fixed', value: '2027-02-01' } }], layout: [{ fields: ['loan_amount'] }] };
    const summary = describeRecipe(savings, context);
    expect(summary.offers).toBe('Offers: Live and Forecast. Currency: EUR (fixed). Opening date defaults to today.');
    expect(summary.transaction).toBe('Deposit of Loan amount (live only)');
    expect(summary.then).toEqual(['runs day ends to 2027-02-01']);
    expect(summary.sections).toEqual(['Untitled (Loan amount)']);
    const chosen = describeRecipe({ ...savings, opening_transaction: { transaction_type: { source: 'field', field: 'term_years' },
      amount: { source: 'field', field: 'loan_amount' } } }, context);
    expect(chosen.transaction).toBe('the type chosen in Term of Loan amount (live only)');
  });
});
