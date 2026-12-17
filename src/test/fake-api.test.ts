import { expect, test } from 'bun:test';
import { AccountHttpError, AccountRevisionConflict, LineageConflict } from '../account-api';
import { fakeApi, problem, reply } from './fake-api';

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
