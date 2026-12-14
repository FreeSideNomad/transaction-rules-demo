import assert from 'node:assert/strict';
import { AccountRevisionConflict } from '../src/account-api';
import { createAccountRestHandler, type AccountRestService } from '../src/account-rest';

const base = new URL('https://example.test/transaction-rules-demo/');
const seen: unknown[] = [];
const service: Partial<AccountRestService> = {
  async listTypes() { return []; },
  async describeType(configuration) {
    seen.push(configuration);
    return { name: 'new_type', properties: ['limit'], positions: ['balance'], dates: [], modes: ['live'], transactionTypes: [], calendars: [], capabilities: { backValuationDays: 0, instalments: false } };
  },
  async getPostings(id, offset, limit) {
    seen.push([id, offset, limit]);
    return { items: [], offset, total: 0 };
  },
  async applyAction(id, revision, token) {
    seen.push([id, revision, token]);
    throw new AccountRevisionConflict();
  },
};
const handler = createAccountRestHandler(service as AccountRestService, base);
const send = (path: string, init?: RequestInit) => handler(new Request(new URL(path, base), init));

assert.deepEqual(await (await send('api/v1/account-type-revisions')).json(), []);
assert.equal((await send('/api/v1/account-type-revisions')).status, 404);
assert.equal((await send('api/v1/accounts/a/postings/unknown')).status, 404);
const method = await send('api/v1/account-type-revisions', { method: 'PATCH' });
assert.equal(method.status, 405);
assert.equal(method.headers.get('allow'), 'GET, POST');
const wrongBody = await send('api/v1/account-type-validations', { method: 'POST', body: '{}' });
assert.equal(wrongBody.status, 415);
const validation = await send('api/v1/account-type-validations', {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"configuration":{"name":"new_type"}}',
});
assert.equal(validation.status, 200);
assert.equal((await validation.json()).name, 'new_type');
assert.deepEqual(seen.shift(), { name: 'new_type' });
assert.equal(validation.headers.get('cache-control'), 'no-store');
assert.equal((await send('api/v1/accounts/a/postings?limit=999')).status, 400);
assert.equal((await send('api/v1/accounts/a/postings?offset=5&limit=10')).status, 200);
assert.deepEqual(seen.shift(), ['a', 5, 10]);
const apply = 'api/v1/accounts/acct/previews/p1/apply';
assert.equal((await send(apply, { method: 'POST' })).status, 428);
assert.equal((await send(apply, { method: 'POST', headers: { 'If-Match': 'garbage' } })).status, 400);
const stale = await send(apply, { method: 'POST', headers: { 'If-Match': '"3"' } });
assert.equal(stale.status, 412);
assert.equal((await stale.json()).code, 'revision_conflict');
assert.deepEqual(seen.shift(), ['acct', 3, 'p1']);

console.log('REST route checks passed.');
