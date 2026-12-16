import { describe, expect, test } from 'bun:test';
import { AccountHttpError } from '../account-api';
import { describeFailure } from './studio-describe';

describe('describeFailure', () => {
  test('worker and engine failures mean the draft could not be checked', () => {
    expect(describeFailure(new AccountHttpError(500, 'internal_error', 'stopped')).state).toBe('unreachable');
    expect(describeFailure(new AccountHttpError(503, 'workspace_unavailable', 'not ready')).state).toBe('unreachable');
    expect(describeFailure(new AccountHttpError(400, 'internal_error', 'x')).state).toBe('unreachable');
    expect(describeFailure(new TypeError('network')).state).toBe('unreachable');
  });
  test('diagnostics from the engine make the draft invalid and keep the code', () => {
    const diagnostics = [{ path: '/configuration/positions/0', code: 'x', message: 'bad' }];
    expect(describeFailure(new AccountHttpError(422, 'configuration_invalid', 'bad', diagnostics)))
      .toEqual({ state: 'invalid', diagnostics, code: 'configuration_invalid' });
  });
  test('a rejection without diagnostics is one problem at the document root, never a presentation pointer', () => {
    expect(describeFailure(new AccountHttpError(422, 'presentation_invalid', 'Nope')))
      .toEqual({ state: 'invalid', diagnostics: [{ path: '', code: 'presentation_invalid', message: 'Nope' }], code: undefined });
  });
});
