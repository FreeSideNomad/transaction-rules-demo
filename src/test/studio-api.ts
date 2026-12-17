import type { AccountApi, CalendarRevision, PublishedAccountType } from '../account-api';
import type { paths } from '../api/schema';
import { fakeApi, fixture, Reply, type Routes } from './fake-api';
import tieredSavings from './fixtures/account-type-tiered-savings-v2.json';
import fixedMortgage from './fixtures/account-type-fixed-mortgage-v1.json';
import calendarMortgage from './fixtures/account-type-calendar-mortgage-v1.json';
import describeFixedMortgage from './fixtures/describe-fixed-mortgage-v1.json';
import describeCalendarMortgage from './fixtures/describe-calendar-mortgage-v1.json';
import describeTieredSavings from './fixtures/describe-tiered-savings-v2.json';
import vocabularyTieredSavings from './fixtures/vocabulary-tiered-savings-v2.json';
import calendars from './fixtures/calendars.json';

/** The seeded revisions a Studio test may open, as the engine answers them (see ui_fixtures.rs). */
export const revisions = {
  'tiered-savings-v2': tieredSavings,
  'fixed-mortgage-v1': fixedMortgage,
  'calendar-mortgage-v1': calendarMortgage,
} as const;

/** GET /calendar-revisions, whole or for one lineage (`?lineage=`), from the seeded calendars. */
const calendarRevisions = ({ query }: { query: URLSearchParams }): CalendarRevision[] => {
  const all = fixture<CalendarRevision[]>(calendars);
  const lineage = query.get('lineage');
  return lineage === null ? all : all.filter(revision => revision.lineage === lineage);
};

const sorted = (value: unknown): unknown => Array.isArray(value) ? value.map(sorted)
  : value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => a < b ? -1 : 1).map(([k, v]) => [k, sorted(v)])) : value;
/** Throws (the preload fails the test with it) unless the request carries exactly what the engine fixture was made from. */
function deepStrictEqual(sent: unknown, expected: unknown) {
  if (JSON.stringify(sorted(sent)) !== JSON.stringify(sorted(expected))) {
    throw new Error(`the request is not the one the engine fixture was made from:\n${JSON.stringify(sent)}\n${JSON.stringify(expected)}`);
  }
}

type DescribeReply = paths['/account-type-validations']['post']['responses'][200]['content']['application/json'];
type Validation = { configuration: object; presentation?: object };

const storedFor = (body: Validation) => {
  const name = (body.configuration as { name?: string }).name;
  return name === 'calendar_mortgage' ? { revision: revisions['calendar-mortgage-v1'], describe: describeCalendarMortgage }
    : name === 'mortgage' ? { revision: revisions['fixed-mortgage-v1'], describe: describeFixedMortgage }
    : name === 'tiered_savings' ? { revision: revisions['tiered-savings-v2'], describe: describeTieredSavings } : undefined;
};

/** The engine's answer for a seeded type's configuration and presentation exactly as stored; anything else throws. */
export function storedDescribe(body: Validation): DescribeReply {
  const stored = storedFor(body);
  if (!stored) throw new Error(`no engine fixture for the validation of ${(body.configuration as { name?: string }).name}`);
  deepStrictEqual(body.configuration, stored.revision.configuration);
  if (body.presentation !== undefined) deepStrictEqual(body.presentation, stored.revision.presentation);
  return fixture<DescribeReply>(stored.describe);
}

/**
 * The validation route of a test that edits the configuration: the stored configuration is answered as stored (the
 * draft's first check can land before the edit); any other must be exactly `edited`, and gets `answer`, the engine's
 * reply to it. After a refusal the Studio asks again without the presentation, to learn the names.
 */
export function validatingEdit(edited: object, answer: () => Reply | ReturnType<typeof fixture>): Routes {
  return {
    'POST /account-type-validations': ({ body }: { body: Validation }) => {
      const stored = storedFor(body);
      if (stored && JSON.stringify(body.configuration) === JSON.stringify(stored.revision.configuration)) return storedDescribe(body);
      deepStrictEqual(body.configuration, edited);
      if (body.presentation !== undefined) deepStrictEqual(body.presentation, storedFor(body)?.revision.presentation);
      return answer();
    },
  } as Routes;
}

/**
 * The Studio over the seeded revisions: what the screens ask for when a draft or revision opens. The engine's
 * checks answer for the savings type; a test adds or overrides routes for what it is about.
 */
export function studioApi(routes: Routes = {}): AccountApi {
  return fakeApi({
    'GET /account-type-revisions': ({ query }) => {
      const all = Object.values(revisions).map(revision => fixture<PublishedAccountType>(revision));
      const lineage = query.get('lineage');
      return lineage === null ? all : all.filter(revision => revision.lineage === lineage);
    },
    'GET /account-type-revisions/{revision}': ({ params }) => {
      const found = (revisions as Record<string, unknown>)[params.revision];
      if (!found) throw new Error(`no fixture for revision ${params.revision}`);
      return fixture(found);
    },
    // What the engine answers for a seeded configuration exactly as stored. An edited one is not that request: the
    // test that edits gives its own route, with an engine fixture made from the edited request.
    'POST /account-type-validations': ({ body }) => storedDescribe(body as Validation),
    'POST /expression-vocabularies': () => fixture(vocabularyTieredSavings),
    'GET /calendar-revisions': calendarRevisions,
    'GET /accounts': () => [],
    'GET /tours': () => [],
    ...routes,
  });
}
