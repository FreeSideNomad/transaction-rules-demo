import { expect, test } from 'bun:test';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { fakeApi, fixture, pending } from '../../test/fake-api';
import { renderStudio } from '../../test/render';
import tieredSavings from '../../test/fixtures/account-type-tiered-savings-v2.json';
import describeTieredSavings from '../../test/fixtures/describe-tiered-savings-v2.json';
import vocabularyTieredSavings from '../../test/fixtures/vocabulary-tiered-savings-v2.json';
import calendars from '../../test/fixtures/calendars.json';
import type { CalendarRevision } from '../../account-api';

/** GET /calendar-revisions, whole or for one lineage (`?lineage=`), from the seeded calendars. */
const calendarRevisions = ({ query }: { query: URLSearchParams }): CalendarRevision[] => {
  const all = fixture<CalendarRevision[]>(calendars);
  const lineage = query.get('lineage');
  return lineage === null ? all : all.filter(revision => revision.lineage === lineage);
};

// Tour anchors are data-tour attributes; the preload makes them Testing Library's test ids.
const at = (key: string) => screen.findByTestId(key);

test('a blank draft carries the anchors the tours build with', async () => {
  const user = userEvent.setup({ delay: null });
  const api = fakeApi({
    'GET /account-type-revisions': () => [fixture(tieredSavings)],
    'GET /accounts': () => [],
    'GET /tours': () => [],
    // The engine's answer is not needed for the anchors: the draft stays "checking".
    'POST /account-type-validations': () => pending(),
    'POST /expression-vocabularies': () => pending(),
    'GET /calendar-revisions': calendarRevisions,
  });
  renderStudio('#/studio/account-types', api);
  await user.click(await at('studio:new'));
  await waitFor(() => expect(window.location.hash).toMatch(/^#\/studio\/drafts\//));
  const description = await at('studio:identity:description');
  expect(description).toBeEnabled();
  expect(description).not.toHaveAttribute('readonly');
  await user.click(await at('studio:positions:add'));
  expect(await at('position:position1')).toBeVisible();
  const name = await at('position:position1:name');
  await user.click(within(name).getByRole('button', { name: 'Rename position1' }));
  await user.clear(within(name).getByRole('textbox'));
  await user.type(within(name).getByRole('textbox'), 'balance{Enter}');
  for (const key of ['position:balance:label', 'position:balance:unit', 'position:balance:replay-minimum']) expect(await at(key)).toBeVisible();
  const expectAnchors = async (section: string, keys: string[]) => {
    await user.click(await at(`studio:nav:${section}`));
    for (const key of keys) expect(await at(key)).toBeVisible();
  };
  await expectAnchors('rates', ['studio:rates:add']);
  await expectAnchors('schedules', ['schedules:add', 'studio:add-calendar:choice', 'studio:add-calendar:bind']);
  await user.click(await at('schedules:add'));
  for (const key of ['frequency', 'interval', 'start', 'adjustment', 'details']) expect(await at(`schedule:schedule1:${key}`)).toBeVisible();
  // The end controls live in the schedule's side panel.
  await user.click(await at('schedule:schedule1:details'));
  expect(await at('schedule:schedule1:end-type')).toBeVisible();
  await user.click(await at('studio:panel:close'));
  await expectAnchors('rules', ['transaction-types:add', 'studio:add-rule']);
  await user.click(await at('transaction-types:add'));
  await user.click(await at('transaction-type:transaction1:details'));
  expect(await at('transaction-type:transaction1:add-rule')).toBeVisible();
  expect(await at('transaction-type:transaction1:maximum-precision')).toBeVisible();
  await user.click(await at('studio:panel:close'));
  await expectAnchors('instalment', ['studio:instalment:enabled', 'constraints:add']);
  await expectAnchors('opening', ['opening-fields:add', 'studio:opening-transaction', 'studio:opening-steps:add']);
  await expectAnchors('screen', ['studio:overview:summary-position']);
});

test('an edit draft of a seeded type carries the row, panel and menu anchors', async () => {
  const user = userEvent.setup({ delay: null });
  const api = fakeApi({
    'GET /account-type-revisions/{revision}': ({ params }) => {
      expect(params.revision).toBe('tiered-savings-v2');
      return fixture(tieredSavings);
    },
    'GET /account-type-revisions': () => [fixture(tieredSavings)],
    'POST /account-type-validations': () => fixture(describeTieredSavings),
    'POST /expression-vocabularies': () => fixture(vocabularyTieredSavings),
    'GET /calendar-revisions': calendarRevisions,
  });
  renderStudio('#/studio/account-types/tiered-savings-v2/edit', api);
  await waitFor(() => expect(window.location.hash).toMatch(/^#\/studio\/drafts\/[0-9a-f]+$/));
  expect(await at('studio:draft-state')).toBeVisible();
  // Validate describes the draft at once, instead of waiting out the 800 ms the draft rests before it does.
  await user.click(await at('studio:validate'));
  await screen.findByText('Valid');
  await user.keyboard('{Escape}');
  await user.click(await at('studio:nav:rules'));
  await user.click(await at('rule:interest'));
  for (const key of ['schedule', 'timing', 'posts', 'name', 'amount']) expect(await at(`rule:interest:${key}`)).toBeVisible();
  await user.click(await at('studio:panel:close'));
  await user.click(await at('studio:add-rule'));
  expect(await at('studio:add-rule:scheduled')).toBeVisible();
  expect(await at('studio:add-rule:triggered')).toBeVisible();
  await user.keyboard('{Escape}');
  await user.click(await at('transaction-type:withdrawal:details'));
  for (const key of ['transaction-type:withdrawal:rule:1:op', 'transaction-type:withdrawal:rule:1:position']) expect(await at(key)).toBeVisible();
  await user.click(await at('studio:panel:close'));

  await user.click(await at('studio:nav:opening'));
  expect(await at('opening-field:initial_deposit:label')).toBeVisible();
  for (const key of ['type', 'unit', 'required', 'min', 'default']) expect(await at(`opening-field:initial_deposit:${key}`)).toBeVisible();
  await user.click(await at('opening-field:initial_deposit:menu'));
  await user.click(await at('opening-field:initial_deposit:details'));
  expect(await at('opening-field:initial_deposit:name')).toBeVisible();
  await user.click(await at('studio:panel:close'));
  expect(await at('source:property:margin')).toBeVisible();
  expect(await at('source:property:margin:comes-from')).toBeVisible();
  await user.click(await at('studio:opening-steps:add'));
  for (const kind of ['solve', 'advance', 'override']) expect(await at(`studio:opening-steps:add:${kind}`)).toBeVisible();
  await user.keyboard('{Escape}');

  await user.click(await at('studio:nav:screen'));
  expect(await at('studio:overview:featured:add')).toBeVisible();
  expect(await at('screen-actions:add')).toBeVisible();
  for (const key of ['label', 'kind', 'transaction-type', 'remove']) expect(await at(`screen-action:withdraw:${key}`)).toBeVisible();
  expect(await at('screen-action:withdraw')).toBeVisible();
});
