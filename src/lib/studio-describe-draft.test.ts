import { describe, expect, test } from 'bun:test';
import { AccountHttpError, type AccountApi } from '../account-api';
import type { Configuration } from './configuration-doc';
import { describeDraft } from './studio-describe';

type Describe = AccountApi['describeType'];
const refused = new AccountHttpError(422, 'configuration_invalid', 'bad',
  [{ path: '/configuration/transaction_types/0/rules/0/1', code: 'unknown_position', message: 'nope is not a position.' }]);
const configuration: Configuration = {
  name: 'tiered_savings', positions: ['balance'], properties: ['margin', 'extra_prop'], dates: [],
  transaction_types: [{ name: 'deposit', rules: [['Credit', 'nope']], maximum_precision: false }],
  rates: [], schedule_types: [], scheduled_transactions: [], triggered_transactions: [],
};

describe('describeDraft', () => {
  test('a configuration the engine refuses still gives the sections the names the draft has', async () => {
    const calls: unknown[][] = [];
    const describeType: Describe = async (...args) => { calls.push(args); throw refused; };
    const outcome = await describeDraft({ describeType }, configuration, { presentation_version: 1 });
    expect(outcome.state).toBe('invalid');
    expect(outcome.code).toBe('configuration_invalid');
    expect(outcome.names?.properties).toEqual(['margin', 'extra_prop']);
    expect(outcome.names?.transactionTypes).toEqual(['deposit']);
    // With a document, it asks once more for the configuration alone before falling back on the draft's names.
    expect(calls.map(call => call.length > 1 && call[1] !== undefined)).toEqual([true, false]);
  });
  test('a refused document keeps the names the engine gives for the configuration alone', async () => {
    const display = { account_type: { label: 'Tiered savings' }, transaction_types: [{ name: 'deposit', external: true }] };
    const descriptor = { name: 'tiered_savings', positions: ['balance'], properties: ['margin'], dates: [], calendars: [],
      modes: ['live'], capabilities: { instalments: false } };
    const describeType = (async (_configuration: unknown, presentation: unknown) => {
      if (presentation) throw new AccountHttpError(422, 'presentation_invalid', 'bad', [{ path: '/positions/x', code: 'unknown_position', message: 'x' }]);
      return { descriptor, display };
    }) as unknown as Describe; // a descriptor with only the fields describeDraft reads
    const outcome = await describeDraft({ describeType }, configuration, { presentation_version: 1 });
    expect(outcome.state).toBe('invalid');
    expect(outcome.code).toBe('presentation_invalid');
    expect(outcome.display).toEqual(display as never);
    expect(outcome.names?.properties).toEqual(['margin']);
    expect(outcome.names?.externalTypes).toEqual(['deposit']);
  });
  test('an engine that cannot be reached gives no names', async () => {
    const describeType: Describe = async () => { throw new AccountHttpError(503, 'workspace_unavailable', 'not ready'); };
    expect(await describeDraft({ describeType }, configuration, undefined)).toEqual({ state: 'unreachable', diagnostics: [] });
  });
});
