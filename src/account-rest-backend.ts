import { bundledAccounts } from './demo-catalog';
import { AccountRevisionConflict, type AccountEngineApi, type AccountPreview, type ConfiguredAccount } from './account-api';
import { AccountHttpError, type AccountResource, type AccountRestService, type PreviewResource } from './account-rest';
import { commitPreview, storePreview } from './account-rest-storage';
import { ensureSeedAccount, listConfiguredAccounts, listPublishedAccountTypes, publishAccountType, readAccountType, readConfiguredAccount } from './persistence';

function resource({ snapshot: { state, ...view }, ...account }: ConfiguredAccount): AccountResource {
  return { ...account, snapshot: view };
}

function previewResource(id: string, { state, ...snapshot }: AccountPreview): PreviewResource {
  return { id, snapshot };
}

async function getStoredType(revision: string) {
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
  let catalog: Promise<Awaited<ReturnType<typeof listPublishedAccountTypes>>> | undefined;
  function bundledTypes() {
    catalog ??= Promise.all(bundledAccounts.map(async ({ configuration, seed }) => ({
      configuration, product_revision: seed.product_revision, descriptor: await engine.describeType(configuration),
    }))).catch(error => { catalog = undefined; throw error; });
    return catalog;
  }

  async function getType(revision: string) {
    return (await bundledTypes()).find(type => type.product_revision === revision) ?? getStoredType(revision);
  }

  async function getOrSeedAccount(id: string) {
    const bundle = bundledAccounts.find(({ seed }) => seed.id === id);
    if (!bundle) return getAccount(id);
    const existing = await readConfiguredAccount(id);
    if (existing) return existing;
    const { seed } = bundle;
    const type = await getType(seed.product_revision);
    let snapshot = await engine.open(type, seed.inputs);
    for (const action of seed.actions) {
      const { projection, ...candidate } = await engine.preview(type, snapshot.state, action);
      snapshot = candidate;
    }
    return ensureSeedAccount({ id, label: seed.label, revision: 1, snapshot });
  }

  return {
    describeType: configuration => validate(engine.describeType(configuration)),
    async publishType(configuration) {
      return publishAccountType(configuration, await validate(engine.describeType(configuration)));
    },
    async listTypes() { return [...await bundledTypes(), ...await listPublishedAccountTypes()]; },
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
      await Promise.all(bundledAccounts.map(({ seed }) => getOrSeedAccount(seed.id)));
      return (await listConfiguredAccounts()).map(resource);
    },
    async getAccount(id) {
      const record = await getOrSeedAccount(id);
      const product = await getType(record.snapshot.productRevision);
      const snapshot = await engine.inspect(product, record.snapshot.state);
      return { record: resource({ ...record, snapshot }), product };
    },
    async getTerms(id, date) {
      const { snapshot } = await getOrSeedAccount(id);
      return validate(engine.terms(await getType(snapshot.productRevision), snapshot.state, date));
    },
    async getPostings(id, offset, limit) {
      const { snapshot } = await getOrSeedAccount(id);
      const postings = snapshot.mode === 'live' ? snapshot.postings : [];
      return { items: postings.slice(offset, offset + limit), offset, total: postings.length };
    },
    async previewAction(id, revision, action) {
      const { revision: current, snapshot } = await getOrSeedAccount(id);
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
