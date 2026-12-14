import type {
  AccountEngineAction, AccountOpening, AccountPreview, AccountTypeDescriptor, AccountTypeRevision, AccountView, AccountTerms,
} from './account-api';

interface Operations {
  describe_account_type: { input: { configuration: unknown }; output: AccountTypeDescriptor };
  open_account: { input: AccountTypeRevision & { inputs: AccountOpening }; output: AccountView };
  inspect_account_terms: { input: AccountTypeRevision & { state: string; date: string }; output: AccountTerms };
  inspect_account: { input: AccountTypeRevision & { state: string }; output: AccountView };
  preview_account: { input: AccountTypeRevision & { state: string; action: AccountEngineAction }; output: AccountPreview };

}

export type Operation = keyof Operations;
export type EngineRequest = {
  [K in Operation]: { id: number; operation: K; input: Operations[K]['input'] };
}[Operation];

export type EngineReply =
  | { id: number; ok: true; result: unknown }
  | { id: number; ok: false; error: string };

export interface EngineApi {
  call<K extends Operation>(operation: K, input: Operations[K]['input']): Promise<Operations[K]['output']>;
}
