import { AccountRevisionConflict, type AccountApi } from './account-api';
import { accountEngineApi } from './engine-api';
import {
  addConfiguredAccount, listConfiguredAccounts, listPublishedAccountTypes, publishAccountType,
  readAccountType, readConfiguredAccount, saveConfiguredAccount,
} from './persistence';

async function getType(revision: string) {
  const product = await readAccountType(revision);
  if (!product) throw new Error('This Account Type revision is unavailable in this browser.');
  return product;
}

async function getRecord(id: string, revision?: number) {
  const record = await readConfiguredAccount(id);
  if (!record) throw new Error('This account is unavailable in this browser.');
  if (revision !== undefined && record.revision !== revision) throw new AccountRevisionConflict();
  return record;
}

export const browserAccountApi: AccountApi = {
  describeType: accountEngineApi.describeType,
  async publishType(configuration) {
    return publishAccountType(configuration, await accountEngineApi.describeType(configuration));
  },
  listTypes: listPublishedAccountTypes,
  getType,
  async previewOpening(revision, inputs) {
    return accountEngineApi.open(await getType(revision), inputs);
  },
  openAccount: addConfiguredAccount,
  listAccounts: listConfiguredAccounts,
  async getAccount(id) {
    const record = await getRecord(id);
    const product = await getType(record.snapshot.productRevision);
    const snapshot = await accountEngineApi.inspect(product, record.snapshot.state);
    return { record: { ...record, snapshot }, product };
  },
  async previewAction(id, revision, action) {
    const { snapshot } = await getRecord(id, revision);
    return accountEngineApi.preview(await getType(snapshot.productRevision), snapshot.state, action);
  },
  async applyAction(id, revision, preview) {
    return saveConfiguredAccount(await getRecord(id, revision), preview);
  },
};
