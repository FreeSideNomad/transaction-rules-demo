import { describe, expect, test } from 'bun:test';
import { bindParam, calendarNote } from './calendar-bindings';

const bindings = [{ name: 'bank_fixture', revision: 'r1', number: 1 }];
const options = { bank_fixture: [{ revision: 'r2', number: 2 }, { revision: 'r1', number: 1 }] };

describe('calendar note', () => {
  test('names each changed binding', () => {
    expect(calendarNote(bindings, { bank_fixture: 'r2' }, options)).toBe('Calendars: bank_fixture revision 2');
  });
  test('is empty when the selection is reverted', () => {
    expect(calendarNote(bindings, { bank_fixture: 'r1' }, options)).toBe('');
  });
  test('falls back to the binding number when the chosen id is not an option', () => {
    expect(calendarNote(bindings, { bank_fixture: 'gone' }, options)).toBe('Calendars: bank_fixture revision 1');
  });
  test('is capped at 200 characters', () => {
    const many = Array.from({ length: 30 }, (_, i) => ({ name: 'calendar_number_' + i, revision: 'a' + i, number: 1 }));
    const chosen = Object.fromEntries(many.map(item => [item.name, 'b']));
    const note = calendarNote(many, chosen, Object.fromEntries(many.map(item => [item.name, [{ revision: 'b', number: 2 }]])));
    expect(note.length).toBe(200);
  });
});

describe('bindParam', () => {
  test('reads bind from the hash query', () => {
    expect(bindParam('#/studio/account-types/x/edit?bind=abc')).toBe('abc');
  });
  test('is undefined when absent or empty', () => {
    expect(bindParam('#/studio/account-types/x/edit')).toBeUndefined();
    expect(bindParam('#/studio/account-types/x/edit?bind=')).toBeUndefined();
  });
});
