export const studioTypesPath = '#/studio/account-types';
export const studioRevisionPath = (revision: string) => '#/studio/account-types/' + encodeURIComponent(revision);
export const studioEditPath = (revision: string, bind?: string) =>
  studioRevisionPath(revision) + '/edit' + (bind !== undefined ? '?bind=' + encodeURIComponent(bind) : '');
export const studioNewTypePath = '#/studio/account-types/new';
export const studioRatesPath = (revision: string) => studioRevisionPath(revision) + '/rates';
export const studioCalendarsPath = '#/studio/calendars';
export const studioCalendarPath = (revision: string) => '#/studio/calendars/' + encodeURIComponent(revision);
export const studioComparePath = (left: string, right: string) =>
  '#/studio/compare?left=' + encodeURIComponent(left) + '&right=' + encodeURIComponent(right);
export { studioPaths } from './studio-routes';
