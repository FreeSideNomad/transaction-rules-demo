import type { Comparison } from '../account-api';
import { fixture, same } from './fake-api';

/**
 * The route for `POST /account-type-comparisons` that answers one comparison from its engine fixture. `expected` is
 * the request ui_fixtures.rs made the fixture from: a request that differs throws (the preload fails the test with it),
 * so the screen cannot drift from what the engine was asked.
 */
export function comparing(expected: object, answer: unknown) {
  return ({ body }: { body: unknown }): Comparison => {
    if (!same(body, expected)) {
      throw new Error(`the request is not the one the engine fixture was made from:\n${JSON.stringify(body)}\n${JSON.stringify(expected)}`);
    }
    return fixture<Comparison>(answer);
  };
}
