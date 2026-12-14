export const studioTypesPath = '#/studio/account-types';
export const studioRevisionPath = (revision: string) => '#/studio/account-types/' + encodeURIComponent(revision);
export const studioEditPath = (revision: string) => studioRevisionPath(revision) + '/edit';
export const studioNewTypePath = '#/studio/account-types/new';
export const studioRatesPath = (revision: string) => studioRevisionPath(revision) + '/rates';
