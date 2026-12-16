import { describe, expect, test } from 'bun:test';
import type { AccountTypeDisplay } from '../../../account-api';
import { sampleForm } from './use-sample-account';

type Field = AccountTypeDisplay['opening']['fields'][number];
const field = (extra: Partial<Field> & { id: string }): Field => ({ label: extra.id, type: 'decimal', modes: ['live', 'forecast'], ...extra });
const display = (fields: Field[], modes: AccountTypeDisplay['opening']['modes'] = ['live', 'forecast']) =>
  ({ opening: { modes, currency_default: 'USD', fields } }) as unknown as AccountTypeDisplay;

describe('sampleForm', () => {
  test('takes the first offered mode, today, and the default currency', () => {
    expect(sampleForm(display([], ['forecast', 'live']), '2026-12-16')).toEqual({ mode: 'forecast', opened_on: '2026-12-16', currency: 'USD', values: {} });
  });
  test('a fixed currency wins', () => {
    const d = display([]); d.opening.currency_fixed = 'EUR';
    expect(sampleForm(d, '2026-12-16').currency).toBe('EUR');
  });
  test('required fields take default, then minimum, then a round sum or one', () => {
    const form = sampleForm(display([
      field({ id: 'a', required: true, default: '5' }), field({ id: 'b', required: true, min: '2' }),
      field({ id: 'c', required: true, unit: 'currency' }), field({ id: 'd', required: true, type: 'integer' }),
      field({ id: 'e', required: true, type: 'date' }), field({ id: 'f', required: true, type: 'choice', options: [{ value: 'x', label: 'X' }] }),
    ]), '2026-12-16');
    expect(form.values).toEqual({ a: '5', b: '2', c: '1000', d: '1', e: '2026-12-16', f: 'x' });
  });
  test('optional fields are left out unless they have a default, fixed ones are kept, other modes are skipped', () => {
    const form = sampleForm(display([
      field({ id: 'a' }), field({ id: 'b', default: '3' }), field({ id: 'c', fixed: '9' }), field({ id: 'd', required: true, modes: ['forecast'] }),
    ], ['live']), '2026-12-16');
    expect(form.values).toEqual({ b: '3', c: '9' });
  });
});
