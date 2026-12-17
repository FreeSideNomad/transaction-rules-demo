import { expect, test } from 'bun:test';
import { AccountHttpError, AccountRevisionConflict, LineageConflict } from '../account-api';
import { fakeApi, fixture, problem, reply, takeHandlerFailures, type Routes } from './fake-api';

const advance = { kind: 'advance', to: '2027-01-01' } as const;

test('a 412 revision conflict from the fake surfaces as AccountRevisionConflict', async () => {
  const api = fakeApi({ 'POST /accounts/{id}/previews': () => problem(412, { code: 'revision_conflict', detail: 'Stale.' }) });
  await expect(api.previewAction('a', 1, advance)).rejects.toBeInstanceOf(AccountRevisionConflict);
});

test('a 409 revision conflict on publishing surfaces as LineageConflict', async () => {
  const api = fakeApi({ 'POST /account-type-revisions': () => problem(409, { code: 'revision_conflict', detail: 'Stale.' }) });
  await expect(api.publishType({})).rejects.toBeInstanceOf(LineageConflict);
});

test('routes see the path parameters, the If-Match header and the body the client sends', async () => {
  let seen: unknown;
  const api = fakeApi({
    'DELETE /accounts/{id}': ({ params, headers, body }) => { seen = [params.id, headers.get('if-match'), body]; return reply(204); },
  });
  await api.deleteAccount('a b', 7);
  expect(seen).toEqual(['a b', '"7"', undefined]);
});

test('a request no route answers fails saying which', async () => {
  const failure = await fakeApi().getAccount('x').catch((error: unknown) => error);
  expect(failure).toBeInstanceOf(AccountHttpError);
  expect((failure as AccountHttpError).message).toBe('not stubbed: GET /accounts/x');
});

test('a throw in a route handler is kept for the preload, which fails the test with it', async () => {
  const boom = new Error('boom');
  const api = fakeApi({ 'GET /accounts/{id}': () => { throw boom; } });
  await expect(api.getAccount('x')).rejects.toBeDefined();
  // Taken here, so this test's own afterEach does not fail on it.
  expect(takeHandlerFailures()).toEqual([boom]);
});

// The schema has no overlapping operations, so these routes are made up (hence the casts).
test('where routes overlap, the one with more literal segments answers, whatever their order', async () => {
  const routes = {
    'GET /accounts/{id}/terms': () => fixture({ by: 'parameter' }),
    'GET /accounts/credit-card/terms': () => fixture({ by: 'literal' }),
  } as unknown as Routes;
  expect(await fakeApi(routes).getTerms('credit-card', '2026-12-31')).toEqual(fixture({ by: 'literal' }));
  expect(await fakeApi(routes).getTerms('other', '2026-12-31')).toEqual(fixture({ by: 'parameter' }));
});

test('two equally specific routes for one request are an error', async () => {
  const routes = {
    'GET /accounts/{id}/terms': () => fixture({}),
    'GET /{collection}/credit-card/terms': () => fixture({}),
  } as unknown as Routes;
  await expect(fakeApi(routes).getTerms('credit-card', '2026-12-31')).rejects.toBeDefined();
  const [failure] = takeHandlerFailures();
  expect((failure as Error).message).toBe("fakeApi: GET /accounts/credit-card/terms fits both 'GET /accounts/{id}/terms' and 'GET /{collection}/credit-card/terms'");
});
