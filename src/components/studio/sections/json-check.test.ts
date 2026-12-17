import { expect, test } from 'bun:test';
import savingsJson from '../../../../engine/fixtures/tiered-savings-v2.json';
import type { Draft } from '../../../lib/studio-drafts';
import { CHANGED, configurationJsonProblem, pendingOutcome, presentationJsonProblem } from './json-check';

const configuration = savingsJson as unknown as Draft['configuration'];
const clone = (): Record<string, unknown> => JSON.parse(JSON.stringify(savingsJson));
const draft = (origin: Draft['origin'], id = 'd1') => ({ id, origin, configuration } as Draft);
const check = (value: Record<string, unknown>, over: Partial<Parameters<typeof configurationJsonProblem>[1]> = {}) =>
  configurationJsonProblem(value, { draft: draft('edit'), lineages: undefined, lineagesFailed: false, drafts: () => [], calendars: undefined, ...over });

test('the configuration of a draft applies when only its settings change', () => {
  const value = clone();
  value.max_back_value_days = 7;
  expect(check(value)).toBeUndefined();
});

test('a configuration without its name is refused', () => {
  const value = clone();
  delete value.name;
  expect(check(value)).toBe('The configuration needs its name.');
});

test('the name of an edit draft cannot be changed from the JSON', () => {
  expect(check({ ...clone(), name: 'another_name' })).toBe('The name is the lineage and cannot change on an edit draft.');
});

test('a new draft cannot take a name only another new draft uses, and waits for the published names', () => {
  const other = { ...draft('new', 'd2'), configuration: { ...configuration, name: 'only_in_a_draft' } } as Draft;
  const over = { draft: draft('new'), lineages: ['tiered_savings'], drafts: () => [draft('new'), other] };
  expect(check({ ...clone(), name: 'only_in_a_draft' }, over)).toBe('An Account Type called only_in_a_draft already exists.');
  expect(check({ ...clone(), name: 'a_brand_new_one' }, over)).toBeUndefined();
  expect(check({ ...clone(), name: 'a_brand_new_one' }, { ...over, lineages: undefined })).toBe('Checking the names that exist…');
});

test('pasted calendars that differ from the chosen ones are refused, the same ones pass', () => {
  const chosen = [{ name: 'uk', holidays: [] }];
  expect(check({ ...clone(), calendars: [{ name: 'made_up' }] }, { calendars: chosen }))
    .toBe('The calendars differ from the ones chosen. Choose calendars in Schedules, not here.');
  expect(check({ ...clone(), calendars: chosen }, { calendars: chosen })).toBeUndefined();
});

test('valid JSON with the wrong shape is refused before anything else is checked', () => {
  expect(check({ ...clone(), name: 'another_name', transaction_types: [{ name: 'a' }] })).toBe('transaction_types[0] has no rules list.');
});

test('text started before the draft changed cannot be applied over the change', () => {
  const text = JSON.stringify(clone());
  expect(pendingOutcome({ text, base: 'what was shown then' }, 'what is shown now', () => undefined)).toEqual({ problem: CHANGED });
  expect(pendingOutcome({ text, base: 'what is shown now' }, 'what is shown now', () => undefined)).toEqual({ value: clone() });
  expect(pendingOutcome({ text: '{ not json', base: 'x' }, 'x', () => undefined)).toMatchObject({ problem: expect.stringMatching(/^Not valid JSON: /) });
  expect(pendingOutcome(undefined, 'x', () => undefined)).toBeUndefined();
});

test('a presentation the sections could not show is refused', () => {
  expect(presentationJsonProblem({ presentation_version: 1, opening: { fields: [null] } })).toBe('opening.fields: entry 1 must be an object.');
  expect(presentationJsonProblem({ presentation_version: 1, account_type: { label: {} } })).toBe('account_type.label must be text.');
  expect(presentationJsonProblem({ presentation_version: '1' })).toBe('presentation_version must be a number.');
  expect(presentationJsonProblem({ presentation_version: 1, account_type: { label: 'Edited by JSON' } })).toBeUndefined();
});
