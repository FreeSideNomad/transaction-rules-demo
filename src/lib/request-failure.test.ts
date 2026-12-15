import { describe, expect, test } from 'bun:test';
import { AccountHttpError, LineageConflict } from '../account-api';
import { requestFailure, UNREACHABLE } from './request-failure';

describe('request failure', () => {
  test('shows the problems the server named, each once', () => {
    const failure = new AccountHttpError(422, 'configuration_invalid', 'The configuration has problems.', [
      { path: '/configuration/positions/1', code: 'duplicate_name', message: 'Another position is named a.' },
      { path: '/configuration/positions/2', code: 'duplicate_name', message: 'Another position is named a.' },
    ]);
    expect(requestFailure(failure)).toBe('Another position is named a.');
  });

  test('shows the detail of a rejection without diagnostics', () => {
    expect(requestFailure(new AccountHttpError(500, 'internal_error', 'The account service stopped. Reload the page.')))
      .toBe('The account service stopped. Reload the page.');
    expect(requestFailure(new LineageConflict())).toBe(new LineageConflict().message);
  });

  test('says the server was not reached only when nothing answered', () => {
    expect(requestFailure(new TypeError('Failed to fetch'))).toBe(UNREACHABLE);
    expect(UNREACHABLE).toBe("Couldn't reach the server. Try again.");
  });
});
