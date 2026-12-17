import type { AccountApi, CalendarRevision, PublishedAccountType } from '../account-api';
import { fakeApi, fixture, type Routes } from './fake-api';
import tieredSavings from './fixtures/account-type-tiered-savings-v2.json';
import fixedMortgage from './fixtures/account-type-fixed-mortgage-v1.json';
import calendarMortgage from './fixtures/account-type-calendar-mortgage-v1.json';
import describeFixedMortgage from './fixtures/describe-fixed-mortgage-v1.json';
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
    // What the engine answers for each seeded configuration as it is; an edited one needs a route of the test's own.
    'POST /account-type-validations': ({ body }) => {
      const name = (body.configuration as { name?: string }).name;
      if (name === 'mortgage') return fixture(describeFixedMortgage);
      if (name === 'tiered_savings') return fixture(describeTieredSavings);
      throw new Error(`no engine fixture for the validation of ${name}`);
    },
    'POST /expression-vocabularies': () => fixture(vocabularyTieredSavings),
    'GET /calendar-revisions': calendarRevisions,
    'GET /accounts': () => [],
    'GET /tours': () => [],
    ...routes,
  });
}
