import type { AccountApi, CalendarRevision } from '../account-api';
import { fixture, problem, type Routes } from './fake-api';
import { studioApi } from './studio-api';
import calendars from './fixtures/calendars.json';

/** The Studio over the seeded revisions, with the one calendar revision a page reads by id (`GET /calendar-revisions/{revision}`). */
export function studioApiWithCalendars(routes: Routes = {}): AccountApi {
  return studioApi({
    'GET /calendar-revisions/{revision}': ({ params }) => {
      const found = fixture<CalendarRevision[]>(calendars).find(revision => revision.revision === params.revision);
      return found ?? problem(404, { code: 'not_found', detail: 'There is no such calendar revision.' }) as never;
    },
    ...routes,
  });
}
