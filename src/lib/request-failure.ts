import { AccountHttpError, AccountRevisionConflict, LineageConflict } from '../account-api';

export const UNREACHABLE = "Couldn't reach the server. Try again.";

/** What to tell the user about a failed API call: the server's words when it answered. */
export function requestFailure(failure: unknown): string {
  if (failure instanceof AccountHttpError) {
    return failure.diagnostics.length
      ? [...new Set(failure.diagnostics.map(item => item.message))].join(' ')
      : failure.message;
  }
  if (failure instanceof LineageConflict || failure instanceof AccountRevisionConflict) return failure.message;
  return UNREACHABLE;
}
