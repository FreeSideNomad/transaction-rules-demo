import { describe, expect, test } from 'bun:test';
import mortgageJson from '../../engine/fixtures/mortgage.json';
import { asConfiguration } from './configuration-doc';
import { addItem, removeItem, setRules, setValidations, updateItem } from './configuration-edit';

const mortgage = { ...asConfiguration(mortgageJson as Record<string, unknown>), extra: 1 };

describe('configuration edits', () => {
  test('addItem appends blank items and keeps unknown members', () => {
    const t = addItem(mortgage, 'transaction_types');
    expect(t.transaction_types.at(-1)).toEqual({ name: 'transaction1', rules: [], maximum_precision: false });
    expect(t.extra).toBe(1);
    expect(addItem(mortgage, 'scheduled_transactions').scheduled_transactions.at(-1)).toEqual({
      name: 'scheduled1', schedule: 'accrual', timing: 'EndOfDay', transaction_type: 'interestAccrued', amount_expression: '0' });
    expect(addItem(mortgage, 'triggered_transactions').triggered_transactions.at(-1)).toEqual({
      name: 'triggered1', trigger: 'interestAccrued', generated: 'interestAccrued', amount_expression: 'transaction.amount' });
    expect(mortgage.transaction_types.length).toBe(4);
  });
  test('blank items fall back to empty names', () => {
    const empty = asConfiguration({});
    expect(addItem(empty, 'scheduled_transactions').scheduled_transactions[0]).toMatchObject({ schedule: '', transaction_type: '' });
    expect(addItem(empty, 'triggered_transactions').triggered_transactions[0]).toMatchObject({ trigger: '', generated: '' });
  });
  test('a default name collision takes the next number', () => {
    const once = addItem(mortgage, 'transaction_types');
    expect(addItem(once, 'transaction_types').transaction_types.at(-1)?.name).toBe('transaction2');
  });
  test('removeItem drops by index', () => {
    const c = removeItem(mortgage, 'scheduled_transactions', 1);
    expect(c.scheduled_transactions.map(s => s.name)).toEqual(['interestAccrued', 'advance']);
    expect(c.extra).toBe(1);
    expect(removeItem(mortgage, 'triggered_transactions', 0).triggered_transactions).toEqual([]);
  });
  test('updateItem patches, deletes on undefined, keeps unknown members', () => {
    const c = updateItem(mortgage, 'scheduled_transactions', 0, { amount_expression: '1' });
    expect(c.scheduled_transactions[0].amount_expression).toBe('1');
    expect(c.scheduled_transactions[1]).toBe(mortgage.scheduled_transactions[1]);
    const f = updateItem(mortgage, 'transaction_types', 0, { frozen: true });
    expect(f.transaction_types[0].frozen).toBe(true);
    const g = updateItem(f, 'transaction_types', 0, { frozen: undefined });
    expect('frozen' in g.transaction_types[0]).toBe(false);
    expect(g.extra).toBe(1);
    const h = updateItem(mortgage, 'triggered_transactions', 0, {});
    expect(h.triggered_transactions).toEqual([]);
  });
  test('setRules and setValidations', () => {
    const c = setRules(mortgage, 0, [['Credit', 'account.accrued']]);
    expect(c.transaction_types[0].rules).toEqual([['Credit', 'account.accrued']]);
    const v = setValidations(c, 0, [{ name: 'n', expression: 'true', reason: 'r' }]);
    expect(v.transaction_types[0].validations).toHaveLength(1);
    const gone = setValidations(v, 0, []);
    expect('validations' in gone.transaction_types[0]).toBe(false);
    expect(gone.transaction_types[0].rules).toEqual([['Credit', 'account.accrued']]);
  });
});
