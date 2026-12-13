export interface Posting {
  sequence: string;
  parent: string | null;
  valueDate: string;
  type: string;
  amount: string;
  adjustment: boolean;
}

export interface SavingsSnapshot {
  state: string;
  history: string;
  ledger: Posting[];
  balance: string;
  accrued: string;
}

export type SavingsChange =
  | { kind: 'deposit'; date: string; amount: string }
  | { kind: 'margin'; date: string; value: string };

export interface MortgageSolution {
  payment: string;
  lastPayment: string;
  endingPosition: string;
  schedule: { date: string; amount: string; fixed: boolean }[];
}

interface Operations {
  open_savings: { input: undefined; output: SavingsSnapshot };
  preview_savings: {
    input: Pick<SavingsSnapshot, 'state' | 'history'> & { change: SavingsChange };
    output: SavingsSnapshot;
  };
  solve_mortgage: {
    input: { fixed: [string, string][]; from: string; adjust_final: boolean };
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
