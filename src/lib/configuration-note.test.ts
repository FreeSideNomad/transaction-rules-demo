import { describe, expect, test } from 'bun:test';
import mortgageJson from '../../engine/fixtures/mortgage.json';
import { asConfiguration } from './configuration-doc';
import { addItem, removeItem, updateItem } from './configuration-edit';
import { configurationNote } from './configuration-note';

const mortgage = asConfiguration(mortgageJson as Record<string, unknown>);

describe('configuration note', () => {
  test('nothing changed is empty', () => {
    expect(configurationNote(mortgage, mortgage)).toBe('');
    expect(configurationNote(undefined, { ...mortgage, transaction_types: [], scheduled_transactions: [], triggered_transactions: [] })).toBe('');
  });
  test('added, removed and changed, matched by name', () => {
    let c = updateItem(addItem(mortgage, 'transaction_types'), 'transaction_types', 4, { name: 'fee' });
    c = removeItem(c, 'transaction_types', 1);
    c = updateItem(c, 'scheduled_transactions', 0, { amount_expression: '1' });
    expect(configurationNote(mortgage, c)).toBe('Transactions: added fee; removed interestCapitalized; changed interestAccrued');
  });
  test('triggered list comes last', () => {
    const c = addItem(addItem(mortgage, 'scheduled_transactions'), 'triggered_transactions');
    expect(configurationNote(mortgage, c)).toBe('Transactions: added scheduled1; added triggered1');
  });
});
