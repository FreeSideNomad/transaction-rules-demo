import { AccountHttpError, LineageConflict, type Diagnostic } from '../account-api';
import { requestFailure } from './request-failure';

export type PublishFailure = { message: string; diagnostics: Diagnostic[]; conflict: boolean };

export function describePublishFailure(failure: unknown, subject = 'Account Type'): PublishFailure {
  if (failure instanceof LineageConflict) {
    const message = `Another revision of this ${subject} was published first. Start again from the latest revision.`;
    return { message, diagnostics: [], conflict: true };
  }
  if (failure instanceof AccountHttpError && failure.diagnostics.length) {
    return { message: '', diagnostics: failure.diagnostics, conflict: false };
  }
  return { message: requestFailure(failure), diagnostics: [], conflict: false };
}
