import { AccountHttpError, type Diagnostic } from '../account-api';

export type DescribeFailure = { state: 'unreachable' } | { state: 'invalid'; diagnostics: Diagnostic[]; code: string | undefined };

/** Whether a failed describe says the draft is wrong (`invalid`) or that the engine could not be asked (`unreachable`). */
export function describeFailure(failure: unknown): DescribeFailure {
  // The worker shim answers 500 internal_error or 503 workspace_unavailable when the engine is down.
  if (!(failure instanceof AccountHttpError) || failure.status >= 500
    || failure.code === 'internal_error' || failure.code === 'workspace_unavailable') return { state: 'unreachable' };
  if (failure.diagnostics.length) return { state: 'invalid', diagnostics: failure.diagnostics, code: failure.code };
  // No pointer to route by: the document root, and no presentation code that would read it as a presentation pointer.
  return { state: 'invalid', diagnostics: [{ path: '', code: failure.code, message: failure.message }], code: undefined };
}
