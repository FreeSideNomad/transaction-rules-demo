import createClient from 'openapi-fetch';
import { AccountHttpError, AccountRevisionConflict, LineageConflict, type AccountApi, type Diagnostic, type WorkspaceDocument } from './account-api';
import type { components, paths } from './api/schema';
import { workerFetch } from './worker-fetch';

type Outcome<T> = { data?: T; error?: unknown; response: Response };

function problem(error: unknown): { code?: string; detail?: string; diagnostics?: Diagnostic[] } {
  return error && typeof error === 'object' ? error : {};
}

async function result<T>(call: Promise<Outcome<T>>): Promise<T> {
  const { data, error, response } = await call;
  if (!response.ok) {
    const { code, detail, diagnostics } = problem(error);
    if (response.status === 412 && code === 'revision_conflict') throw new AccountRevisionConflict();
    if (response.status === 409 && code === 'revision_conflict') throw new LineageConflict();
    throw new AccountHttpError(
      response.status, code ?? 'http_error', detail ?? 'Account API request failed.', diagnostics,
    );
  }
  return data as T;
}

export function createRestAccountApi(base: URL, transport: (request: Request) => Promise<Response> = fetch): AccountApi {
  const client = createClient<paths>({ baseUrl: new URL('api/v1', base).href, fetch: transport });
  const ifMatch = (revision: number) => ({ 'If-Match': '"' + revision + '"' });

  return {
    describeType: (configuration, presentation) => result(client.POST('/account-type-validations', {
      body: { configuration, ...(presentation && { presentation }) },
    })),
    validateExpression: (configuration, expression, place) => result(client.POST('/expression-validations', {
      body: { configuration, expression, place },
    })),
    expressionVocabulary: configuration => result(client.POST('/expression-vocabularies', {
      body: { configuration },
    })),
    publishType: (configuration, publication = {}) => result(client.POST('/account-type-revisions', {
      body: { configuration, ...publication },
    })),
    resetWorkspace: async () => { await result(client.POST('/workspace/reset', {})); },
    exportWorkspace: async () => ({
      ...await result(client.GET('/workspace/export', {})),
      exported_at: new Date().toISOString(),
    }),
    importWorkspace: async document => {
      await result(client.POST('/workspace/import', { body: document as WorkspaceDocument }));
    },
    listTypes: lineage => result(client.GET('/account-type-revisions', { params: { query: lineage !== undefined ? { lineage } : {} } })),
    getType: revision => result(client.GET('/account-type-revisions/{revision}', { params: { path: { revision } } })),
    listCalendars: lineage => result(client.GET('/calendar-revisions', { params: { query: lineage !== undefined ? { lineage } : {} } })),
    getCalendar: revision => result(client.GET('/calendar-revisions/{revision}', { params: { path: { revision } } })),
    publishCalendar: (calendar, base_revision) => result(client.POST('/calendar-revisions', {
      body: { calendar, ...(base_revision !== undefined && { base_revision }) },
    })),
    listHolidaySets: () => result(client.GET('/holiday-sets')),
    getHolidaySet: (id, through) => result(client.GET('/holiday-sets/{id}', {
      params: { path: { id }, query: through !== undefined ? { through } : {} },
    })),
    previewOpening: (productRevision, inputs) => result(client.POST('/account-opening-previews', { body: { productRevision, inputs } })),
    previewOpeningForm: (productRevision, form) => result(client.POST('/account-opening-previews', { body: { productRevision, form } })),
    compareTypes: (left, right, form, through) => result(client.POST('/account-type-comparisons', {
      body: {
        left: left as components['schemas']['ComparisonTarget'],
        right: right as components['schemas']['ComparisonTarget'],
        form,
        ...(through && { through }),
      },
    })),
    openAccount: (label, previewId) => result(client.POST('/accounts', { body: { label, previewId } })),
    listAccounts: () => result(client.GET('/accounts')),
    getAccount: id => result(client.GET('/accounts/{id}', { params: { path: { id } } })),
    getTerms: (id, asOf) => result(client.GET('/accounts/{id}/terms', { params: { path: { id }, query: { asOf } } })),
    compareAccounts: (id, other) => result(client.GET('/accounts/{id}/comparison', {
      params: { path: { id }, query: { with: other } },
    })),
    getChart: id => result(client.GET('/accounts/{id}/chart', { params: { path: { id } } })),
    getPostings: (id, offset, limit) => result(client.GET('/accounts/{id}/postings', {
      params: { path: { id }, query: { offset, limit } },
    })),
    previewAction: (id, revision, action) => result(client.POST('/accounts/{id}/previews', {
      params: { path: { id }, header: ifMatch(revision) }, body: { action },
    })),
    applyAction: (id, revision, previewId) => result(client.POST('/accounts/{id}/previews/{previewId}/apply', {
      params: { path: { id, previewId }, header: ifMatch(revision) },
    })),
    listTours: () => result(client.GET('/tours', {})),
    getTour: id => result(client.GET('/tours/{id}', { params: { path: { id } } })),
    openTourAccount: id => result(client.POST('/tours/{id}/accounts', { params: { path: { id } } })),
    deleteAccount: async (id, revision) => {
      await result(client.DELETE('/accounts/{id}', { params: { path: { id }, header: ifMatch(revision) } }));
    },
  };
}

const base = new URL(import.meta.env.BASE_URL, window.location.origin);
export const browserAccountApi = createRestAccountApi(base, workerFetch);
