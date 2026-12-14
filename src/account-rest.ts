import {
  AccountRevisionConflict, type AccountAction, type AccountOpening, type AccountPosting,
  type AccountPreview, type AccountTerms, type AccountTypeDescriptor, type AccountView, type PublishedAccountType,
} from './account-api';

export const accountApiPath = 'api/v1/';

type WithoutState<T> = T extends unknown ? Omit<T, 'state'> : never;

export interface AccountResource {
  id: string;
  label: string;
  revision: number;
  snapshot: WithoutState<AccountView>;
}

export interface AccountDetailResource {
  record: AccountResource;
  product: PublishedAccountType;
}

export interface PreviewResource {
  id: string;
  snapshot: WithoutState<AccountPreview>;
}

export interface PostingPage {
  items: AccountPosting[];
  offset: number;
  total: number;
}

export interface AccountRestService {
  describeType(configuration: unknown): Promise<AccountTypeDescriptor>;
  publishType(configuration: unknown): Promise<PublishedAccountType>;
  listTypes(): Promise<PublishedAccountType[]>;
  getType(revision: string): Promise<PublishedAccountType>;
  previewOpening(revision: string, inputs: AccountOpening): Promise<PreviewResource>;
  openAccount(label: string, previewId: string): Promise<AccountResource>;
  listAccounts(): Promise<AccountResource[]>;
  getAccount(id: string): Promise<AccountDetailResource>;
  getTerms(id: string, date: string): Promise<AccountTerms>;
  getPostings(id: string, offset: number, limit: number): Promise<PostingPage>;
  previewAction(id: string, revision: number, action: AccountAction): Promise<PreviewResource>;
  applyAction(id: string, revision: number, previewId: string): Promise<AccountResource>;
}

export class AccountHttpError extends Error {
  constructor(readonly status: number, readonly code: string, message: string) {
    super(message);
  }
}

type Body = Record<string, unknown>;

async function body(request: Request): Promise<Body> {
  if (request.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase() !== 'application/json') {
    throw new AccountHttpError(415, 'unsupported_media_type', 'Send a JSON request body.');
  }
  let data: unknown;
  try { data = await request.json(); }
  catch { throw new AccountHttpError(400, 'invalid_json', 'The request body is not valid JSON.'); }
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw new AccountHttpError(400, 'invalid_body', 'Send a JSON object.');
  }
  return data as Body;
}

function field<T>(data: Body, name: string, check: (value: unknown) => boolean): T {
  const value = data[name];
  if (!check(value)) throw new AccountHttpError(400, 'invalid_field', 'Provide a valid ' + name + '.');
  return value as T;
}

const isString = (value: unknown) => typeof value === 'string' && value.trim().length > 0;
const isObject = (value: unknown) => Boolean(value && typeof value === 'object' && !Array.isArray(value));

function expectedRevision(request: Request) {
  const value = request.headers.get('if-match');
  if (value === null) {
    throw new AccountHttpError(428, 'revision_required', 'Supply the account revision in If-Match.');
  }
  const match = /^"([1-9]\d*)"$/.exec(value);
  const revision = Number(match?.[1]);
  if (!Number.isSafeInteger(revision)) {
    throw new AccountHttpError(400, 'invalid_revision', 'If-Match must contain a quoted account revision.');
  }
  return revision;
}

function windowValue(query: URLSearchParams, key: string, fallback: number, minimum: number, maximum: number) {
  const text = query.get(key);
  if (text === null) return fallback;
  const value = Number(text);
  if (!/^\d+$/.test(text) || !Number.isSafeInteger(value) || value < minimum || value > maximum) {
    throw new AccountHttpError(400, 'invalid_pagination', 'Invalid ' + key + ' for the postings page.');
  }
  return value;
}

export function createAccountRestHandler(service: AccountRestService, base: URL) {
  const prefix = new URL(accountApiPath, base).pathname;

  function reply(data: unknown, status = 200, headers: HeadersInit = {}) {
    return Response.json(data, { status, headers: { 'Cache-Control': 'no-store', ...headers } });
  }
  const accountPath = (id: string) => prefix + 'accounts/' + encodeURIComponent(id);
  const revisionHeaders = ({ revision }: { revision: number }) => ({ ETag: '"' + revision + '"' });
  function method(request: Request, allowed: string) {
    if (request.method !== allowed) {
      return reply({ code: 'method_not_allowed', detail: 'This method is unavailable for the resource.' }, 405, { Allow: allowed });
    }
  }

  async function route(request: Request) {
    const url = new URL(request.url);
    if (url.origin !== base.origin || !url.pathname.startsWith(prefix)) {
      throw new AccountHttpError(404, 'not_found', 'No such account API resource.');
    }
    let parts: string[];
    try { parts = url.pathname.slice(prefix.length).split('/').map(decodeURIComponent); }
    catch { throw new AccountHttpError(400, 'invalid_path', 'The request path is malformed.'); }
    const [collection, id, resource, preview, verb] = parts;
    if (collection === 'account-type-validations' && parts.length === 1) {
      const invalid = method(request, 'POST');
      if (invalid) return invalid;
      return reply(await service.describeType(field(await body(request), 'configuration', isObject)));
    }
    if (collection === 'account-type-revisions' && parts.length === 1) {
      if (request.method === 'GET') return reply(await service.listTypes());
      if (request.method !== 'POST') return method(request, 'GET, POST')!;
      const published = await service.publishType(field(await body(request), 'configuration', isObject));
      return reply(published, 201, { Location: prefix + collection + '/' + encodeURIComponent(published.product_revision) });
    }
    if (collection === 'account-type-revisions' && id && parts.length === 2) {
      return method(request, 'GET') ?? reply(await service.getType(id));
    }
    if (collection === 'account-opening-previews' && parts.length === 1) {
      const invalid = method(request, 'POST');
      if (invalid) return invalid;
      const data = await body(request);
      return reply(await service.previewOpening(field(data, 'productRevision', isString), field(data, 'inputs', isObject)), 201);
    }
    if (collection === 'accounts' && parts.length === 1) {
      if (request.method === 'GET') return reply(await service.listAccounts());
      if (request.method !== 'POST') return method(request, 'GET, POST')!;
      const data = await body(request);
      const account = await service.openAccount(field<string>(data, 'label', isString).trim(), field(data, 'previewId', isString));
      return reply(account, 201, { Location: accountPath(account.id), ...revisionHeaders(account) });
    }
    if (collection === 'accounts' && id && parts.length === 2) {
      const invalid = method(request, 'GET');
      if (invalid) return invalid;
      const detail = await service.getAccount(id);
      return reply(detail, 200, revisionHeaders(detail.record));
    }
    if (collection === 'accounts' && id && resource === 'terms' && parts.length === 3) {
      const invalid = method(request, 'GET');
      if (invalid) return invalid;
      const date = url.searchParams.get('asOf');
      if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
        throw new AccountHttpError(400, 'invalid_date', 'Supply an asOf date in YYYY-MM-DD format.');
      }
      return reply(await service.getTerms(id, date));
    }
    if (collection === 'accounts' && id && resource === 'postings'  && parts.length === 3) {
      return method(request, 'GET') ?? reply(await service.getPostings(id,
        windowValue(url.searchParams, 'offset', 0, 0, Number.MAX_SAFE_INTEGER),
        windowValue(url.searchParams, 'limit', 50, 1, 200)));
    }
    if (collection === 'accounts' && id && resource === 'previews') {
      if (parts.length === 3) {
        const invalid = method(request, 'POST');
        if (invalid) return invalid;
        const revision = expectedRevision(request);
        const action = field<AccountAction>(await body(request), 'action', isObject);
        const candidate = await service.previewAction(id, revision, action);
        return reply(candidate, 201);
      }
      if (preview && verb === 'apply' && parts.length === 5) {
        const invalid = method(request, 'POST');
        if (invalid) return invalid;
        const account = await service.applyAction(id, expectedRevision(request), preview);
        return reply(account, 200, revisionHeaders(account));
      }
    }
    throw new AccountHttpError(404, 'not_found', 'No such account API resource.');
  }

  return async (request: Request): Promise<Response> => {
    try {
      return await route(request);
    } catch (failure) {
      if (failure instanceof AccountRevisionConflict) {
        return reply({ code: 'revision_conflict', detail: failure.message }, 412);
      }
      if (failure instanceof AccountHttpError) {
        return reply({ code: failure.code, detail: failure.message }, failure.status);
      }
      return reply({ code: 'internal_error', detail: 'The account service could not complete the request.' }, 500);
    }
  };
}
