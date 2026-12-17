import type { AccountApi, Diagnostic } from '../account-api';
import { createRestAccountApi } from '../account-rest-api';
import type { paths } from '../api/schema';

// A fake of the REST API, not of AccountApi: components get the app's real client (createRestAccountApi), whose
// transport answers from the routes a test gives. So the client's paths, If-Match headers and error mapping
// (412 → AccountRevisionConflict, 409 → LineageConflict) run in every component test.

type Method = 'get' | 'post' | 'delete';
type Operation<P extends keyof paths, M extends Method> = NonNullable<paths[P][M]>;
/** `'GET /accounts/{id}'`, … : every operation in api/openapi.yaml. */
export type Route = { [P in keyof paths]: { [M in Method]: paths[P][M] extends undefined | never ? never : `${Uppercase<M>} ${P}` }[Method] }[keyof paths];
type Parts<R extends Route> = R extends `${infer M} ${infer P}` ? [Lowercase<M> & Method, P & keyof paths] : never;
type Op<R extends Route> = Operation<Parts<R>[1], Parts<R>[0]>;
type Json<T> = T extends { content: { 'application/json': infer B } } ? B : never;
type Success<O> = O extends { responses: infer Rs } ? { [S in keyof Rs]: S extends 200 | 201 ? Json<Rs[S]> : never }[keyof Rs] : never;
type RequestBody<O> = O extends { requestBody?: { content: { 'application/json': infer B } } } ? B : undefined;

/** A reply other than the operation's success body: an error, or 204. */
export class Reply { constructor(readonly status: number, readonly body?: unknown) {} }

export interface RouteRequest<R extends Route> {
  /** Path parameters by name, decoded. */
  params: Record<string, string>;
  query: URLSearchParams;
  headers: Headers;
  body: RequestBody<Op<R>>;
}

/** What a route answers: the operation's success body (sent as 200), or a `reply`/`problem`. */
export type Handler<R extends Route> = (request: RouteRequest<R>) => Success<Op<R>> | Reply | Promise<Success<Op<R>> | Reply>;
export type Routes = { [R in Route]?: Handler<R> };

/** An answer with any status and body. */
export const reply = (status: number, body?: unknown) => new Reply(status, body);

/** A problem response as the engine sends one (`code`, `detail`, optional `diagnostics`), e.g. read from a fixture. */
export const problem = (status: number, body: { code: string; detail: string; diagnostics?: Diagnostic[] }): Reply => reply(status, body);

const sorted = (value: unknown): unknown => Array.isArray(value) ? value.map(sorted)
  : value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => a < b ? -1 : 1).map(([k, v]) => [k, sorted(v)])) : value;
/** Whether two JSON values are equal whatever the order of their keys: a request against the one a fixture was made from. */
export const same = (a: unknown, b: unknown) => JSON.stringify(sorted(a)) === JSON.stringify(sorted(b));

/** A revision list route, whole or for one lineage (`?lineage=`). */
export const byLineage = <T extends { lineage: string }>(all: T[]) => ({ query }: { query: URLSearchParams }): T[] => {
  const lineage = query.get('lineage');
  return lineage === null ? all : all.filter(revision => revision.lineage === lineage);
};

/** Never answers: the screen stays waiting (an engine check "running", say). */
export const pending = <T>(): Promise<T> => new Promise(() => undefined);

/**
 * A fixture as the type a route answers. JSON imports widen string unions to `string`, so this is the one cast
 * component tests make; the files come from engine/src/tests/ui_fixtures.rs, which keeps them true to the engine.
 */
export const fixture = <T>(json: unknown): T => json as T;

/** The path parameters if `path` fits `template` (`/accounts/{id}`), segment by segment. */
function match(template: string, path: string): Record<string, string> | undefined {
  const want = template.split('/'), got = path.split('/');
  if (want.length !== got.length) return undefined;
  const params: Record<string, string> = {};
  for (const [i, part] of want.entries()) {
    const name = /^\{(\w+)\}$/.exec(part)?.[1];
    if (name && got[i]) params[name] = decodeURIComponent(got[i]);
    else if (part !== got[i]) return undefined;
  }
  return params;
}

const json = (status: number, body: unknown) => new Response(body === undefined ? null : JSON.stringify(body), {
  status, headers: body === undefined ? {} : { 'content-type': 'application/json' },
});

/** Errors thrown inside route handlers (a failed `expect`, say) since the last call; see `takeHandlerFailures`. */
const failures: unknown[] = [];

/**
 * Returns and forgets what route handlers threw. The preload fails the test with the first one: the client turns a
 * throw into a rejected request, which a component may catch and show, so the test could pass without it.
 */
export function takeHandlerFailures(): unknown[] { return failures.splice(0); }

/** The routes that fit a request, most literal segments first; two equally specific routes are an error. */
function pick(routes: Routes, method: string, path: string) {
  const fits = (Object.entries(routes) as [string, Handler<Route>][]).flatMap(([route, handler]) => {
    const [verb, template] = route.split(' ');
    const params = verb === method ? match(template, path) : undefined;
    return params ? [{ route, handler, params, literal: template.split('/').filter(part => !part.startsWith('{')).length }] : [];
  }).sort((a, b) => b.literal - a.literal);
  if (fits.length > 1 && fits[0].literal === fits[1].literal) {
    throw new Error(`fakeApi: ${method} ${path} fits both '${fits[0].route}' and '${fits[1].route}'`);
  }
  return fits[0];
}

/**
 * The app's REST client over a fake server that answers from `routes`. A request no route answers gets
 * 501 `not_stubbed`, which the client throws as an AccountHttpError saying "not stubbed: GET /…".
 * Where routes overlap (`/accounts/{id}` and `/accounts/new`), the one with more literal segments answers.
 */
export function fakeApi(routes: Routes = {}): AccountApi {
  const base = new URL('http://localhost/');
  const prefix = new URL('api/v1', base).pathname;
  return createRestAccountApi(base, async request => {
    const url = new URL(request.url);
    const path = url.pathname.slice(prefix.length);
    const text = await request.text();
    try {
      const found = pick(routes, request.method, path);
      if (!found) return json(501, { code: 'not_stubbed', detail: `not stubbed: ${request.method} ${path}` });
      const body = text ? JSON.parse(text) : undefined;
      const answer = await found.handler({ params: found.params, query: url.searchParams, headers: request.headers, body });
      return answer instanceof Reply ? json(answer.status, answer.body) : json(200, answer);
    } catch (failure) {
      failures.push(failure);
      throw failure;
    }
  });
}
