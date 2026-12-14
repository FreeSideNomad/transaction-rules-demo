import type {
  AccountAction, AccountEngineApi, AccountOpening, AccountPreview, AccountTypeDescriptor, AccountTypeRevision, AccountView,
} from './account-api';

export interface Posting {
  sequence: string;
  parent: string | null;
  valueDate: string;
  actionDate: string | null;
  type: string;
  amount: string;
  adjustment: boolean;
  legacyAdjustment?: AdjustmentAmounts | null;
  systemGenerated: boolean;
  frozen: boolean;
  positions: Record<SavingsPosition, string>;
}

export type SavingsPosition = 'balance' | 'accrued';

interface AdjustmentAmounts {
  previousAmount: string;
  recalculatedAmount: string;
}

export interface SavingsOperation {
  kind: 'deposit' | 'withdrawal' | 'margin' | 'day_end';
  valueDate: string;
  actionDate: string;
  input: string | null;
  postings: string[];
  frozenPostings: string[];
  adjustments: Record<string, AdjustmentAmounts>;
}

export interface SavingsSnapshot {
  state: string;
  history: string;
  ledger: Posting[];
  balance: string;
  accrued: string;
  openDate: string;
  earliestValueDate: string;
  actionDates: Record<string, string>;
  operations: SavingsOperation[];
  productRevision: SavingsProductRevision;
}

type SavedSavingsPayload = Pick<SavingsSnapshot, 'state' | 'history'> & {
  action_dates?: SavingsSnapshot['actionDates'];
  operations?: SavingsSnapshot['operations'];
};

export function savedSavingsPayload({ state, history, actionDates, operations }: SavingsSnapshot): SavedSavingsPayload {
  return { state, history, action_dates: actionDates, operations };
}

export type SavingsChange =
  | { kind: 'deposit' | 'withdrawal'; date: string; amount: string }
  | { kind: 'margin'; date: string; value: string };

interface EffectivePropertyValue {
  effectiveFrom: string;
  value: string;
}

export interface SavingsTerms {
  openedOn: string;
  properties: { name: string; active: EffectivePropertyValue | null; timeline: EffectivePropertyValue[] }[];
  rules: { name: string; kind: 'schedule' | 'scheduled_transaction' | 'trigger' | 'rate'; source: string; ruleId: string | null }[];
}

export type SavingsProductRevision = 'tiered-savings-v1' | 'tiered-savings-v2';
export const savingsProductRevision = 'tiered-savings-v2';

export interface MortgageSolution {
  state: string;
  payment: string;
  lastPayment: string;
  endingPosition: string;
  totalPayments: string;
  schedule: { date: string; amount: string; fixed: boolean; adjusted: boolean }[];
}

export interface MortgageInputs {
  fixed: [string, string][];
  from: string;
  adjust_final: boolean;
}

interface Operations {
  describe_account_type: { input: { configuration: unknown }; output: AccountTypeDescriptor };
  open_account: { input: AccountTypeRevision & { inputs: AccountOpening }; output: AccountView };
  inspect_account: { input: AccountTypeRevision & { state: string }; output: AccountView };
  preview_account: { input: AccountTypeRevision & { state: string; action: AccountAction }; output: AccountPreview };
  open_savings: { input: undefined; output: SavingsSnapshot };
  open_savings_account: {
    input: { product_revision: typeof savingsProductRevision; opened_on: string; opening_deposit: string | null; margin: string };
    output: SavingsSnapshot;
  };
  preview_savings: {
    input: SavedSavingsPayload & { change: SavingsChange };
    output: SavingsSnapshot;
  };
  inspect_savings: { input: SavedSavingsPayload; output: SavingsSnapshot };
  inspect_savings_terms: { input: SavedSavingsPayload & { date: string }; output: SavingsTerms };
  preview_savings_day_end: { input: SavedSavingsPayload & { target_open_date?: string }; output: { pending: string; snapshot: SavingsSnapshot } };
  confirm_savings_day_end: { input: SavedSavingsPayload & { pending: string }; output: SavingsSnapshot };
  solve_mortgage: {
    input: MortgageInputs;
    output: MortgageSolution;
  };
  restore_mortgage: {
    input: { state: string };
    output: MortgageSolution;
  };
  validate_account_type: {
    input: { configuration: unknown };
    output: { name: string };
  };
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

export function createWorkerEngine(): EngineApi {
  const worker = new Worker(new URL('./engine.worker.ts', import.meta.url), { type: 'module' });
  const pending = new Map<number, { resolve: (result: unknown) => void; reject: (error: Error) => void }>();
  let nextId = 1;
  let failure: Error | undefined;
  worker.onmessage = ({ data }: MessageEvent<EngineReply>) => {
    const request = pending.get(data.id);
    if (!request) return;
    pending.delete(data.id);
    if (data.ok) request.resolve(data.result);
    else request.reject(new Error(data.error));
  };
  worker.onerror = () => {
    failure = new Error('The engine worker could not start. Verify the WASM build and reload.');
    for (const request of pending.values()) request.reject(failure);
    pending.clear();
  };
  return {
    call<K extends Operation>(operation: K, input: Operations[K]['input']) {
      if (failure) return Promise.reject(failure);
      const id = nextId++;
      return new Promise<Operations[K]['output']>((resolve, reject) => {
        pending.set(id, { resolve: result => resolve(result as Operations[K]['output']), reject });
        worker.postMessage({ id, operation, input });
      });
    },
  };
}

export const engine = createWorkerEngine();

export const accountEngineApi: AccountEngineApi = {
  describeType: configuration => engine.call('describe_account_type', { configuration }),
  open: ({ configuration, product_revision }, inputs) => engine.call('open_account', { configuration, product_revision, inputs }),
  inspect: ({ configuration, product_revision }, state) => engine.call('inspect_account', { configuration, product_revision, state }),
  preview: ({ configuration, product_revision }, state, action) => engine.call('preview_account', { configuration, product_revision, state, action }),
};
