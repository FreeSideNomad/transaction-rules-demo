import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { studioNext, syncStudioFlag } from './studio-flag';

const store = new Map<string, string>();
const real = (globalThis as { localStorage?: Storage }).localStorage;
const install = (impl: Partial<Storage>) => Object.defineProperty(globalThis, 'localStorage', { value: impl, configurable: true });

beforeEach(() => {
  store.clear();
  install({ getItem: k => store.get(k) ?? null, setItem: (k, v) => void store.set(k, v), removeItem: k => void store.delete(k) });
});
afterEach(() => Object.defineProperty(globalThis, 'localStorage', { value: real, configurable: true }));

const q = (s: string) => new URLSearchParams(s);

describe('studio flag', () => {
  test('is off by default', () => expect(studioNext()).toBe(false));
  test('?studio=next turns it on', () => { syncStudioFlag(q('studio=next')); expect(studioNext()).toBe(true); });
  test('?studio=old turns it off', () => { syncStudioFlag(q('studio=next')); syncStudioFlag(q('studio=old')); expect(studioNext()).toBe(false); });
  test('an absent or other value leaves it as is', () => {
    syncStudioFlag(q('studio=next'));
    syncStudioFlag(q('')); syncStudioFlag(q('studio=maybe'));
    expect(studioNext()).toBe(true);
  });
  test('storage that throws means off and does not throw', () => {
    const boom = () => { throw new Error('denied'); };
    install({ getItem: boom, setItem: boom, removeItem: boom });
    expect(() => syncStudioFlag(q('studio=next'))).not.toThrow();
    expect(studioNext()).toBe(false);
  });
});
