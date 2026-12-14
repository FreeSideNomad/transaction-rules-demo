export type AccountMode = 'live' | 'forecast';

export interface AccountTypeDescriptor {
  name: string;
  positions: string[];
  properties: string[];
  dates: string[];
  modes: AccountMode[];
  transactionTypes: string[];
  capabilities: { backValuationDays: number; instalments: boolean };
}

export interface AccountTypeRevision {
  configuration: unknown;
  product_revision: string;
}

export interface AccountOpening {
  mode: AccountMode;
  opened_on: string;
  properties: Record<string, string>;
  dates: Record<string, string>;
  opening_posting?: { transaction_type: string; amount: string };
}

export interface AccountPosting {
  sequence: string;
  parent: string | null;
  type: string;
  valueDate: string;
  amount: string;
  adjustment: boolean;
  systemGenerated: boolean;
}

export type AccountAction =
  | { kind: 'post'; transaction_type: string; amount: string; value_date: string }
  | { kind: 'advance' | 'forecast'; to: string }
  | { kind: 'solve'; from: string; fixed: Record<string, string>; adjust_final: boolean };

export type AccountPreview = AccountView & {
  projection?: {
    through: string;
    positions: AccountView['positions'];
    postings: AccountPosting[];
  } | { payment: string; finalPayment: string; endingPosition: string };
};

export type AccountView = {
  productRevision: string;
  state: string;
  openedOn: string;
  positions: { name: string; amount: string }[];
} & (
  | { mode: 'live'; businessDate: string; postings: AccountPosting[] }
  | { mode: 'forecast'; instalments: { date: string; amount: string }[] }
);

export interface AccountEngineApi {
  describeType(configuration: unknown): Promise<AccountTypeDescriptor>;
  open(revision: AccountTypeRevision, inputs: AccountOpening): Promise<AccountView>;
  inspect(revision: AccountTypeRevision, state: string): Promise<AccountView>;
  preview(revision: AccountTypeRevision, state: string, action: AccountAction): Promise<AccountPreview>;
}

export interface PublishedAccountType extends AccountTypeRevision {
  descriptor: AccountTypeDescriptor;
}

export interface ConfiguredAccount {
  id: string;
  label: string;
  revision: number;
  snapshot: AccountView;
}

export interface AccountDetail {
  record: ConfiguredAccount;
  product: PublishedAccountType;
}

export class AccountRevisionConflict extends Error {
  constructor() {
    super('This account changed in another tab. Review a fresh preview before applying.');
  }
}

export interface AccountApi {
  describeType(configuration: unknown): Promise<AccountTypeDescriptor>;
  publishType(configuration: unknown): Promise<PublishedAccountType>;
  listTypes(): Promise<PublishedAccountType[]>;
  getType(revision: string): Promise<PublishedAccountType>;
  previewOpening(revision: string, inputs: AccountOpening): Promise<AccountView>;
  openAccount(label: string, preview: AccountView): Promise<ConfiguredAccount>;
  listAccounts(): Promise<ConfiguredAccount[]>;
  getAccount(id: string): Promise<AccountDetail>;
  previewAction(id: string, revision: number, action: AccountAction): Promise<AccountPreview>;
  applyAction(id: string, revision: number, preview: AccountView): Promise<ConfiguredAccount>;
}
