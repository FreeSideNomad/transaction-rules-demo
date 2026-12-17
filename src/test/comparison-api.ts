import type { Comparison } from '../account-api';
import { fixture } from './fake-api';

const sorted = (value: unknown): unknown => Array.isArray(value) ? value.map(sorted)
  : value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => a < b ? -1 : 1).map(([k, v]) => [k, sorted(v)])) : value;

/**
 * The route for `POST /account-type-comparisons` that answers one comparison from its engine fixture. `expected` is
 * the request ui_fixtures.rs made the fixture from: a request that differs throws (the preload fails the test with it),
 * so the screen cannot drift from what the engine was asked.
 */
export function comparing(expected: object, answer: unknown) {
  return ({ body }: { body: unknown }): Comparison => {
    if (JSON.stringify(sorted(body)) !== JSON.stringify(sorted(expected))) {
      throw new Error(`the request is not the one the engine fixture was made from:\n${JSON.stringify(sorted(body))}\n${JSON.stringify(sorted(expected))}`);
    }
    return fixture<Comparison>(answer);
  };
}
