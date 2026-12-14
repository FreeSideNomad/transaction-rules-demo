import { AccountRevisionConflict, type AccountEngineApi, type AccountPreview, type ConfiguredAccount } from './account-api';
import { AccountHttpError, type AccountResource, type AccountRestService, type PreviewResource } from './account-rest';
import { commitPreview, storePreview } from './account-rest-storage';
import { listConfiguredAccounts, listPublishedAccountTypes, publishAccountType, readAccountType, readConfiguredAccount } from './persistence';

function resource({ snapshot: { state, ...view }, ...account }: ConfiguredAccount): AccountResource {
  return { ...account, snapshot: view };
}

function previewResource(id: string, { state, ...snapshot }: AccountPreview): PreviewResource {
  return { id, snapshot };
}

async function getType(revision: string) {
  const type = await readAccountType(revision);
  if (!type) throw new AccountHttpError(404, 'account_type_not_found', 'This Account Type revision is unavailable.');
  return type;
}

async function getAccount(id: string) {
  const account = await readConfiguredAccount(id);
  if (!account) throw new AccountHttpError(404, 'account_not_found', 'This account is unavailable.');
  return account;
}

async function validate<T>(operation: Promise<T>): Promise<T> {
  try { return await operation; }
  catch (error) {
    throw new AccountHttpError(422, 'engine_rejected', error instanceof Error ? error.message : String(error));
  }
}

export function createBrowserRestBackend(engine: AccountEngineApi): AccountRestService {
  return {
    describeType: configuration => validate(engine.describeType(configuration)),
    async publishType(configuration) {
      return publishAccountType(configuration, await validate(engine.describeType(configuration)));
    },
    listTypes: listPublishedAccountTypes,
    getType,
    async previewOpening(revision, inputs) {
      const product = await getType(revision);
      const snapshot = await validate(engine.open(product, inputs));
      return previewResource(await storePreview({ kind: 'opening', snapshot }), snapshot);
    },
    async openAccount(label, id) {
      return resource(await commitPreview(id, { kind: 'opening', label }));
    },
    async listAccounts() {
      return (await listConfiguredAccounts()).map(resource);
    },
    async getAccount(id) {
      const record = await getAccount(id);
      const product = await getType(record.snapshot.productRevision);
      const snapshot = await engine.inspect(product, record.snapshot.state);
      return { record: resource({ ...record, snapshot }), product };
    },
    async getPostings(id, offset, limit) {
      const { snapshot } = await getAccount(id);
      const postings = snapshot.mode === 'live' ? snapshot.postings : [];
      return { items: postings.slice(offset, offset + limit), offset, total: postings.length };
    },
    async previewAction(id, revision, action) {
      const { revision: current, snapshot } = await getAccount(id);
      if (current !== revision) throw new AccountRevisionConflict();
      const product = await getType(snapshot.productRevision);
      const candidate = await validate(engine.preview(product, snapshot.state, action));
      const token = await storePreview({ kind: 'action', accountId: id, revision, snapshot: candidate });
      return previewResource(token, candidate);
    },
    async applyAction(accountId, revision, id) {
      return resource(await commitPreview(id, { kind: 'action', accountId, revision }));
    },
  };
}
