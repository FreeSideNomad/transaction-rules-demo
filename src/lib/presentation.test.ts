import { describe, expect, test } from 'bun:test';
import { labelWithin } from './presentation';

describe('labelWithin', () => {
  test('the engine label wins, then the authored one, then the name', () => {
    expect(labelWithin([{ name: 'deposit', label: 'Money in' }], { deposit: { label: 'Deposit' } }, 'deposit')).toBe('Money in');
    expect(labelWithin([], { deposit: { label: 'Deposit' } }, 'deposit')).toBe('Deposit');
    expect(labelWithin([], {}, 'deposit')).toBe('deposit');
    expect(labelWithin([], undefined, 'deposit')).toBe('deposit');
  });
});
